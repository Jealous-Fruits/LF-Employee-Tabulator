const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(require.resolve("./form.js"), "utf8");
const managementFields = [
  "Employee_Number", "Request_Status", "Requester", "Referrer",
  "Requested_WorkProgram", "Farm", "Role", "Rate", "Requested_Arrival",
  "First_Name", "Last_Name", "Phone_Number", "Email", "Flight_Number",
  "Flight_Carrier", "Flight_Origin", "Flight_Destination", "Flight_Date",
  "TransferGroupID", "Gender",
];
const transferGroupFields = [
  "TransferGroupID", "TransferType", "Business", "Slots", "StartDate", "EndDate",
];

function row(labels, baseId, values = {}) {
  return Object.fromEntries(labels.map((label, index) => [
    label,
    {
      fieldId: baseId + index,
      componentType: label === "Rate" || label === "Slots" ? "Number" :
        ["Requested_Arrival", "Flight_Date"].includes(label) ? "DateTime" :
          ["StartDate", "EndDate"].includes(label) ? "Date" : "SingleLine",
      settings: { label },
      data: values[label] ?? "",
    },
  ]));
}

function setup(managementRows) {
  const handlers = new Map();
  const lookupHandlers = new Map();
  const timers = [];
  const tables = {
    93: [row(["Employee_Number", "FullName", "Status"], 500)],
    186: [row(["Employee_Number"], 510)],
    123: [row(["Employee_Number", "Birthdate", "Gender"], 520)],
    124: [row(["Employee_Number", "Workprogram"], 530)],
    111: [row(["Worksite"], 540)],
    190: managementRows ?? [row(managementFields, 600)],
    211: [row(managementFields, 700)],
    234: [row(transferGroupFields, 800)],
    241: [row(transferGroupFields, 900)],
  };
  const context = vm.createContext({
    console: { info() {}, warn() {}, error() {}, debug() {} },
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; },
    clearTimeout() {},
    window: {
      location: { origin: "https://sandbox-forms.laserfiche.ca" },
      parent: { frames: [] },
      addEventListener() {},
    },
    LFForm: {
      onFormSubmission() {},
      onFieldChange(handler, { fieldId }) { handlers.set(fieldId, handler); },
      onLookupDone(handler, { lookupRuleId }) { lookupHandlers.set(lookupRuleId, handler); },
      getFieldValues({ fieldId }) {
        if (fieldId === 110) return "HR";
        return tables[fieldId] ?? "";
      },
    },
  });
  vm.runInContext(source, context);
  return { context, handlers, lookupHandlers, timers };
}

test("pending workers are selected from the consolidated set and mapped", () => {
  const bridge = setup([
    row(managementFields, 600, {
      Employee_Number: "-2",
      Request_Status: "Requested",
      First_Name: "Ana",
      Last_Name: "Lopez",
      Farm: "North",
      Requested_WorkProgram: "LMIA",
      Gender: "F",
    }),
    row(managementFields, 600, { Employee_Number: "123", Request_Status: "Arrived" }),
  ]);
  const workers = bridge.context.readPendingWorkerRequestRows();
  assert.equal(workers.length, 1);
  assert.equal(workers[0].FullName, "Lopez, Ana");
  assert.equal(workers[0].Worksite, "North");
  assert.equal(workers[0].WorkProgram, "LMIA");
  assert.equal(workers[0].Status, "Requested");
  assert.equal(workers[0].Gender, "F");
});

test("input readiness uses the discovered last field and lookup fallback", () => {
  const bridge = setup();
  assert.ok(bridge.handlers.has(600 + managementFields.length - 1));
  assert.ok(bridge.lookupHandlers.has(1));
  bridge.lookupHandlers.get(1)();
  assert.equal(
    vm.runInContext('receivedDataComponents.has("managementInput")', bridge.context),
    false,
  );
  const fallback = bridge.timers.find(({ delay }) => delay === 5000);
  assert.ok(fallback);
  fallback.callback();
  assert.equal(
    vm.runInContext('receivedDataComponents.has("managementInput")', bridge.context),
    true,
  );
});

test("non-HR initialization removes Gender from management rows", () => {
  const bridge = setup([
    row(managementFields, 600, {
      Employee_Number: "-2",
      Request_Status: "Requested",
      Gender: "F",
    }),
  ]);
  const payload = bridge.context.buildEmployeeRequestsTabData(
    "Manager",
    [],
    bridge.context.readManagementRows(),
  );
  assert.equal(Object.hasOwn(payload.flights[0], "Gender"), false);
});
