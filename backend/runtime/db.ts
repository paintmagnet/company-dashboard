// A small Convex-style document API over one Postgres table:
//   docs(id text pk, tbl text, ct double precision, doc jsonb)
// Data is small (a few MB), so index ranges, ordering and uniqueness are
// applied in memory after an equality pre-filter done by Postgres (doc @> {...}).
import schema from "../../convex/schema";

type Sql = any;
export type Doc = Record<string, unknown> & { _id: string; _creationTime: number };

const indexFields = new Map<string, Map<string, string[]>>();
for (const [table, def] of Object.entries((schema as any).tables as Record<string, any>)) {
  const m = new Map<string, string[]>();
  for (const ix of def.indexes ?? []) m.set(ix.indexDescriptor, ix.fields);
  m.set("by_creation_time", []);
  indexFields.set(table, m);
}

function newId(): string {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("") + Date.now().toString(36);
}

/** Convex ordering: undefined < null < number < boolean < string. */
function rank(x: unknown): number {
  if (x === undefined) return 0;
  if (x === null) return 1;
  if (typeof x === "number" || typeof x === "bigint") return 2;
  if (typeof x === "boolean") return 3;
  if (typeof x === "string") return 4;
  return 5;
}
export function cmp(a: unknown, b: unknown): number {
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 2 || ra === 3) return Number(a) - Number(b);
  if (ra === 4) return (a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0;
  return 0;
}

const clean = (o: Record<string, unknown>) => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && k !== "_id" && k !== "_creationTime") out[k] = v;
  return out;
};
const toDoc = (r: { id: string; ct: number; doc: Record<string, unknown> }): Doc => ({ ...r.doc, _id: r.id, _creationTime: Number(r.ct) });

type Range = { field: string; op: "eq" | "gt" | "gte" | "lt" | "lte"; value: unknown };

class IndexRange {
  conds: Range[] = [];
  private add(op: Range["op"], field: string, value: unknown) {
    this.conds.push({ field, op, value });
    return this;
  }
  eq(f: string, v: unknown) { return this.add("eq", f, v); }
  gt(f: string, v: unknown) { return this.add("gt", f, v); }
  gte(f: string, v: unknown) { return this.add("gte", f, v); }
  lt(f: string, v: unknown) { return this.add("lt", f, v); }
  lte(f: string, v: unknown) { return this.add("lte", f, v); }
}

const get = (d: Doc, path: string) => path.split(".").reduce<unknown>((o, k) => (o == null ? undefined : (o as any)[k]), d);

class Query {
  private conds: Range[] = [];
  private fields: string[] = [];
  private dir: "asc" | "desc" = "asc";
  private filters: Array<(d: Doc) => boolean> = [];
  constructor(private db: Db, private table: string) {}

  withIndex(name: string, fn?: (q: IndexRange) => IndexRange) {
    const f = indexFields.get(this.table)?.get(name);
    if (f === undefined) throw new Error(`Unknown index ${this.table}.${name}`);
    this.fields = f;
    if (fn) this.conds = fn(new IndexRange()).conds;
    return this;
  }
  order(dir: "asc" | "desc") { this.dir = dir; return this; }
  filter(fn: (q: any) => any) {
    // Convex filter expressions: only the forms built from q.eq/q.field are supported.
    const q = {
      field: (f: string) => (d: Doc) => get(d, f),
      eq: (a: any, b: any) => (d: Doc) => cmp(typeof a === "function" ? a(d) : a, typeof b === "function" ? b(d) : b) === 0,
      neq: (a: any, b: any) => (d: Doc) => cmp(typeof a === "function" ? a(d) : a, typeof b === "function" ? b(d) : b) !== 0,
      and: (...xs: any[]) => (d: Doc) => xs.every((x) => x(d)),
      or: (...xs: any[]) => (d: Doc) => xs.some((x) => x(d)),
      not: (x: any) => (d: Doc) => !x(d),
    };
    this.filters.push(fn(q));
    return this;
  }

  private async rows(): Promise<Doc[]> {
    const eq: Record<string, unknown> = {};
    for (const c of this.conds) if (c.op === "eq" && c.value !== undefined && !c.field.includes(".")) eq[c.field] = c.value;
    const raw = await this.db.select(this.table, eq);
    let docs = raw.filter((d) =>
      this.conds.every((c) => {
        const r = cmp(get(d, c.field), c.value);
        return c.op === "eq" ? r === 0 : c.op === "gt" ? r > 0 : c.op === "gte" ? r >= 0 : c.op === "lt" ? r < 0 : r <= 0;
      }),
    );
    for (const f of this.filters) docs = docs.filter(f);
    const keys = [...this.fields, "_creationTime"];
    docs.sort((a, b) => {
      for (const k of keys) {
        const r = cmp(get(a, k), get(b, k));
        if (r !== 0) return r;
      }
      return 0;
    });
    if (this.dir === "desc") docs.reverse();
    return docs;
  }
  collect() { return this.rows(); }
  async take(n: number) { return (await this.rows()).slice(0, n); }
  async first() { return (await this.rows())[0] ?? null; }
  async unique() {
    const r = await this.rows();
    if (r.length > 1) throw new Error(`unique() found ${r.length} documents in ${this.table}`);
    return r[0] ?? null;
  }
  async *[Symbol.asyncIterator]() { for (const d of await this.rows()) yield d; }
}

export class Db {
  writes = 0;
  constructor(private sql: Sql, private writable: boolean) {}

  async select(table: string, eq: Record<string, unknown>): Promise<Doc[]> {
    const rows = Object.keys(eq).length === 0
      ? await this.sql`select id, ct, doc from docs where tbl = ${table}`
      : await this.sql`select id, ct, doc from docs where tbl = ${table} and doc @> ${this.sql.json(eq)}`;
    return rows.map(toDoc);
  }

  query(table: string) { return new Query(this, table); }

  async get(a: string, b?: string): Promise<Doc | null> {
    const id = b ?? a;
    const rows = b === undefined
      ? await this.sql`select id, ct, doc from docs where id = ${id}`
      : await this.sql`select id, ct, doc from docs where id = ${id} and tbl = ${a}`;
    return rows.length ? toDoc(rows[0]) : null;
  }

  normalizeId(_table: string, id: string) { return id; }

  private w() {
    if (!this.writable) throw new Error("Writes are only allowed in mutations");
    this.writes++;
  }

  async insert(table: string, value: Record<string, unknown>): Promise<string> {
    this.w();
    const id = newId();
    const ct = Date.now() + Math.random() / 1000;
    await this.sql`insert into docs (id, tbl, ct, doc) values (${id}, ${table}, ${ct}, ${this.sql.json(clean(value))})`;
    return id;
  }

  async patch(a: string, b: unknown, c?: Record<string, unknown>): Promise<void> {
    this.w();
    const [id, fields] = c === undefined ? [a, b as Record<string, unknown>] : [b as string, c];
    const cur = await this.get(id);
    if (cur === null) throw new Error(`patch: document ${id} not found`);
    const next: Record<string, unknown> = { ...cur };
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    await this.sql`update docs set doc = ${this.sql.json(clean(next))} where id = ${id}`;
  }

  async replace(a: string, b: unknown, c?: Record<string, unknown>): Promise<void> {
    this.w();
    const [id, value] = c === undefined ? [a, b as Record<string, unknown>] : [b as string, c];
    await this.sql`update docs set doc = ${this.sql.json(clean(value))} where id = ${id}`;
  }

  async delete(a: string, b?: string): Promise<void> {
    this.w();
    await this.sql`delete from docs where id = ${b ?? a}`;
  }
}
