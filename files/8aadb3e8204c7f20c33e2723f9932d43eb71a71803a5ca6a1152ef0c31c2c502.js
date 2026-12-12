(() => {
  // src/shared/suppliers/snapchatads_bridge.js
  (() => {
    const READY_ATTR = "data-tailride-snapchatads-bridge-ready";
    const REQUEST_EVENT = "tailride:snapchatads:request";
    const RESPONSE_EVENT = "tailride:snapchatads:response";
    const root = document.documentElement;
    if (!root || root.getAttribute(READY_ATTR) === "1") return;
    root.setAttribute(READY_ATTR, "1");
    const name = (value) => ({ kind: "Name", value });
    const variable = (value) => ({ kind: "Variable", name: name(value) });
    const nonNull = (type) => ({ kind: "NonNullType", type: { kind: "NamedType", name: name(type) } });
    const field = (value, args, selections) => ({
      kind: "Field",
      name: name(value),
      ...args ? { arguments: args.map(([key, variableName]) => ({ kind: "Argument", name: name(key), value: variable(variableName) })) } : {},
      ...selections ? { selectionSet: { kind: "SelectionSet", selections: selections.map((s) => field(s)) } } : {}
    });
    const query = (operationName, variables, rootField) => ({
      kind: "Document",
      definitions: [{
        kind: "OperationDefinition",
        operation: "query",
        name: name(operationName),
        variableDefinitions: variables.map(([variableName, type]) => ({ kind: "VariableDefinition", variable: variable(variableName), type: nonNull(type) })),
        selectionSet: { kind: "SelectionSet", selections: [rootField] }
      }]
    });
    const RECEIPTS = query(
      "CreditCardTaxReceiptsByAdAccountAndYear",
      [["adAccountId", "ID"], ["year", "Number"]],
      field("creditCardTaxReceipts", [["adAccountId", "adAccountId"], ["year", "year"]], ["adAccountId", "billingPeriod", "invoiceId", "amountMicro", "currency"])
    );
    const SIGNED_URL = query(
      "CreditCardTaxReceiptSignedUrl",
      [["adAccountId", "ID"], ["invoiceId", "ID"]],
      field("creditCardTaxReceiptSignedUrl", [["adAccountId", "adAccountId"], ["invoiceId", "invoiceId"]], ["signedUrl"])
    );
    document.addEventListener(REQUEST_EVENT, async (event) => {
      let request;
      try {
        request = JSON.parse(event.detail);
      } catch (e) {
        return;
      }
      if (!request || !request.requestId) return;
      const respond = (payload) => document.dispatchEvent(new CustomEvent(RESPONSE_EVENT, {
        detail: JSON.stringify(Object.assign({ requestId: request.requestId }, payload))
      }));
      const client = window.__APOLLO_CLIENT__;
      if (!client || typeof client.query !== "function") {
        respond({ error: "no_apollo_client" });
        return;
      }
      try {
        if (request.kind === "accounts") {
          const keys = Object.keys(client.cache && client.cache.extract && client.cache.extract() || {});
          respond({ accounts: keys.filter((key) => key.startsWith("AdAccount:")).map((key) => key.slice("AdAccount:".length)) });
          return;
        }
        if (request.kind === "receipts") {
          const result = await client.query({ query: RECEIPTS, variables: { adAccountId: String(request.adAccountId), year: Number(request.year) }, fetchPolicy: "network-only" });
          respond({ receipts: result && result.data && result.data.creditCardTaxReceipts || [] });
          return;
        }
        if (request.kind === "signedUrl") {
          const result = await client.query({ query: SIGNED_URL, variables: { adAccountId: String(request.adAccountId), invoiceId: String(request.invoiceId) }, fetchPolicy: "network-only" });
          respond({ signedUrl: result && result.data && result.data.creditCardTaxReceiptSignedUrl && result.data.creditCardTaxReceiptSignedUrl.signedUrl || null });
          return;
        }
        respond({ error: "unknown_request" });
      } catch (e) {
        respond({ error: String(e && e.message || e) });
      }
    });
  })();
})();
