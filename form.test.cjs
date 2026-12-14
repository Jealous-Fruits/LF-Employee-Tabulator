const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(require.resolve("./form.js"), "utf8");

function createBridge(failingFieldId, userRole = "") {
  const writes = [];
  const addedRows = [];
  const deletedRows = [];
  const messageListeners = [];
  const context = vm.createContext({
    console: { info() {}, warn() {}, error() {}, debug() {} },
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout() { return 1; },
    clearTimeout() {},
    window: {
      location: { origin: "https://sandbox-forms.laserfiche.ca" },
      parent: { frames: [] },
      addEventListener(type, listener) {
        if (type === "message") messageListeners.push(listener);
      },
    },
    LFForm: {
      onFormSubmission() {},
      onFieldChange() {},
      getFieldValues({ fieldId }) {
        if (fieldId === 110) return userRole;
        if (fieldId !== 71) return "";
        return [{
          employeeNumber: {
            fieldId: 72,
            settings: { label: "EmployeeNumber" },
            data: "100",
          },
        }];
      },
      async addRow(selector, count) {
        addedRows.push({ ...selector, count });
      },
      async setFieldValues(selector, value) {
        assert.ok(Number.isInteger(selector.fieldId), "Undefined output field ID");
        writes.push({ ...selector, value: JSON.parse(JSON.stringify(value)) });
        if (selector.fieldId === failingFieldId) throw new Error("Write failed");
      },
      async deleteRow(selector, index) {
        deletedRows.push({ ...selector, index });
      },
    },
  });
  vm.runInContext(source, context);
  context.__bridgeConstants = vm.runInContext(
    "({ FIELD_IDS, DATA_COMPONENTS })",
    context,
  );
  return { context, writes, addedRows, deletedRows, messageListeners };
}

const request = {
  Employee_Number: "101",
  Request_Status: "Flight Booked",
  Farm: "North",
  Preferred_Arrival_By: { dateStr: "2027-01-02" },
  Flight_Number: "AC123",
  Flight_Carrier: "Air Canada",
  Flight_Origin: "YVR",
  Flight_Destination: "YLW",
  Flight_DateTime: { dateStr: "2027-01-02", timeStr: "09:30:00 AM" },
  Rate: "18.00",
  Role: "Field Hand",
  Workprogram: "Canadian",
  FullName: "Example Worker",
};

test("HR flight saves write only current request and flight fields", async () => {
  const bridge = createBridge();
  const changes = { employeeRequests: { requests: [request] } };
  const operation = bridge.context.getSaveOperation("hr-flight", changes);
  const result = await bridge.context.writeSaveComponents(changes, operation, "HR");

  assert.equal(result.components.employeeRequests, 1);
  assert.deepEqual(bridge.addedRows, [{ fieldId: 71, count: 1 }]);
  assert.deepEqual(bridge.writes, [
    { fieldId: 72, index: 1, value: "101" },
    { fieldId: 74, index: 1, value: "Flight Booked" },
    { fieldId: 75, index: 1, value: "North" },
    { fieldId: 76, index: 1, value: request.Preferred_Arrival_By },
    { fieldId: 77, index: 1, value: "AC123" },
    { fieldId: 113, index: 1, value: "Air Canada" },
    { fieldId: 114, index: 1, value: "YVR" },
    { fieldId: 115, index: 1, value: "YLW" },
    { fieldId: 116, index: 1, value: request.Flight_DateTime },
    { fieldId: 182, index: 1, value: "18.00" },
  ]);
  assert.deepEqual(bridge.deletedRows, []);
});

for (const role of ["Manager", "SeniorManager"]) {
  test(`${role} returning-request saves allow an omitted Rate`, async () => {
    const bridge = createBridge();
    const normalizedRequest = bridge.context.normalizeSaveRequest(
      "employeeRequests",
      { ...request, Request_Status: "Requested", Rate: "" },
      0,
      3,
      new Map(),
      new Map(),
      role,
    );
    const changes = {
      employeeRequests: { requests: [normalizedRequest] },
    };
    const operation = bridge.context.getSaveOperation(role, changes);
    await bridge.context.writeSaveComponents(changes, operation, role);

    assert.deepEqual(
      bridge.writes.filter(({ fieldId }) => fieldId === 188 || fieldId === 182),
      [
        { fieldId: 182, index: 1, value: "" },
        { fieldId: 188, index: 1, value: "Field Hand" },
      ],
    );
    assert.deepEqual(bridge.deletedRows, []);
  });
}

test("manager returning-request saves still require Role", () => {
  const bridge = createBridge();
  assert.throws(
    () => bridge.context.normalizeSaveRequest(
      "employeeRequests",
      { ...request, Request_Status: "Requested", Role: "", Rate: "" },
      0,
      3,
      new Map(),
      new Map(),
      "Manager",
    ),
    /requires Role/,
  );
});

test("SeniorManager returning requests are submitted as Approved", () => {
  const bridge = createBridge();
  const normalized = bridge.context.normalizeSaveRequest(
    "employeeRequests",
    { ...request, Request_Status: "Requested", Rate: "" },
    0,
    3,
    new Map(),
    new Map(),
    "SeniorManager",
  );

  assert.equal(normalized.Request_Status, "Approved");
});

test("Manager returning requests remain Requested", () => {
  const bridge = createBridge();
  const normalized = bridge.context.normalizeSaveRequest(
    "employeeRequests",
    { ...request, Request_Status: "Requested", Rate: "" },
    0,
    3,
    new Map(),
    new Map(),
    "Manager",
  );

  assert.equal(normalized.Request_Status, "Requested");
});

for (const [role, expectedStatus] of [
  ["SeniorManager", "Approved"],
  ["Manager", "Pending"],
  ["HR", "Pending"],
]) {
  test(`${role} new-worker requests are submitted as ${expectedStatus}`, () => {
    const bridge = createBridge();
    const normalized = bridge.context.normalizeSaveRequest(
      "additionalWorkers",
      {
        Employee_Number: "-2",
        Worksite: "North",
        Role: "Field Hand",
        WorkProgram: "Canadian",
      },
      0,
      3,
      new Map(),
      new Map(),
      role,
    );

    assert.equal(normalized.Status, expectedStatus);
  });
}

test("pending-worker flight-only writes exclude hiring fields", async () => {
  const bridge = createBridge();
  const saved = await bridge.context.appendEmployeeRequestsToOutputTable(
    [{ ...request, Employee_Number: "-1" }],
    true,
  );
  assert.equal(saved, 1);
  assert.deepEqual(
    bridge.writes.map(({ fieldId }) => fieldId),
    [72, 77, 113, 114, 115, 116],
  );
});

test("failed flight writes still roll back the appended row", async () => {
  const bridge = createBridge(116);
  await assert.rejects(
    bridge.context.appendEmployeeRequestsToOutputTable([request]),
    /Write failed/,
  );
  assert.deepEqual(bridge.deletedRows, [{ fieldId: 71, index: 1 }]);
});

test("additional-worker requests accept an omitted rate", () => {
  const bridge = createBridge();
  const normalized = bridge.context.normalizeAdditionalWorkerRequest(
    {
      Employee_Number: "-2",
      Worksite: "North",
      Role: "Field Hand",
      WorkProgram: "Canadian",
    },
    0,
    3,
  );

  assert.equal(normalized.Rate, "");
  assert.equal(normalized.Status, "Pending");
});

test("loading progress adds HR-only data and reports received components", () => {
  const bridge = createBridge(undefined, "HR");
  const before = bridge.context.buildDataProgress();

  assert.ok(before.components.some(({ name }) => name === "employeePii"));
  assert.equal(
    before.components.find(({ name }) => name === "employeeTable").loaded,
    false,
  );

  bridge.context.markDataComponentReceived("employeeTable");
  const after = bridge.context.buildDataProgress();
  assert.equal(
    after.components.find(({ name }) => name === "employeeTable").loaded,
    true,
  );
  assert.equal(
    after.components.find(({ name }) => name === "employeeTable").label,
    "Employees",
  );
  assert.equal(
    after.components.some(({ name }) =>
      String(name).toLowerCase().includes("accommodation")
    ),
    false,
  );
});

test("Do Not Hire readiness listens to field 187 rather than table 186", () => {
  const bridge = createBridge();
  const { DATA_COMPONENTS, FIELD_IDS } = bridge.context.__bridgeConstants;
  const component = DATA_COMPONENTS.doNotHireList;

  assert.equal(component.table, 186);
  assert.equal(component.ready, 187);
  assert.equal(FIELD_IDS.doNotHireList.employeeNumber, 187);
});

test("table conversion preserves field metadata and filters blank rows", () => {
  const bridge = createBridge();
  const table = bridge.context.toTabulatorData([
    {
      first: {
        fieldId: 98,
        settings: { label: "EmployeeNumber", attributeName: "employee", componentType: "SingleLine" },
        data: "101",
      },
    },
    {
      first: {
        fieldId: 98,
        settings: { label: "EmployeeNumber", attributeName: "employee", componentType: "SingleLine" },
        data: "",
      },
    },
  ], "employees", true);

  assert.deepEqual(JSON.parse(JSON.stringify(table)), {
    columns: [{ title: "EmployeeNumber", field: "EmployeeNumber", fieldId: 98 }],
    columnMetadata: [{
      label: "EmployeeNumber",
      attributeName: "employee",
      componentType: "SingleLine",
      fieldId: 98,
    }],
    rows: [{ EmployeeNumber: "101" }],
  });
});

test("retrying a save skips completed writes and rejects a different payload", async () => {
  const bridge = createBridge();
  const changes = { employeeRequests: { requests: [request] } };
  const operation = bridge.context.getSaveOperation("retry-1", changes);
  await bridge.context.writeSaveComponents(changes, operation, "HR");
  const writeCount = bridge.writes.length;

  const retry = bridge.context.getSaveOperation("retry-1", changes);
  await bridge.context.writeSaveComponents(changes, retry, "HR");
  assert.equal(bridge.writes.length, writeCount);
  assert.equal(bridge.addedRows.length, 1);
  assert.throws(
    () => bridge.context.getSaveOperation("retry-1", { employeeRequests: { requests: [] } }),
    /cannot be reused with different changes/,
  );
});

test("message bridge rejects untrusted saves and acknowledges an empty valid save", async () => {
  const bridge = createBridge(undefined, "Manager");
  const sent = [];
  const iframe = { postMessage(message, origin) { sent.push({ message, origin }); } };
  const otherFrame = { postMessage() { throw new Error("Untrusted frame received a reply"); } };
  const origin = "https://jealous-fruits.github.io";
  const dispatch = async (event) => {
    for (const listener of bridge.messageListeners) await listener(event);
  };

  await dispatch({ origin, source: iframe, data: { type: "employee-tabulator:ready" } });
  const save = {
    type: "employee-request:save",
    operationId: "empty-save",
    schemaVersion: 3,
    changes: { employeeRequests: { requests: [] } },
  };
  const countBefore = sent.length;
  await dispatch({ origin: "https://untrusted.example", source: iframe, data: save });
  await dispatch({ origin, source: otherFrame, data: save });
  assert.equal(sent.length, countBefore);

  await dispatch({ origin, source: iframe, data: save });
  assert.equal(sent.at(-1).message.type, "employee-request:saved");
  assert.equal(sent.at(-1).message.operationId, "empty-save");
  assert.equal(sent.at(-1).message.rowsSaved, 0);
  assert.equal(sent.at(-1).origin, origin);
  assert.equal(bridge.writes.length, 0);
});
