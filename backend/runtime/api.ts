// Function references: `internal.ghl.syncLocation` -> { __path: "ghl.syncLocation" }.
function ref(path: string[]): any {
  return new Proxy(
    {},
    {
      get(_t, p) {
        if (p === "__path") return path.join(".");
        if (typeof p === "symbol" || p === "then") return undefined;
        return ref([...path, p]);
      },
    },
  );
}
export const api: any = ref([]);
export const internal: any = ref([]);
export const components: any = ref(["__components"]);
