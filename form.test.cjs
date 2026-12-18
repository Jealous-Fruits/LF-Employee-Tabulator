const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const vm = require("node:vm");

const source = readFileSync(require.resolve("./form.js"), "utf8");

const OUTPUT_COLUMNS = [
  ["Employee_Number", "SingleLine"],
  ["Request_Status", "SingleLine"],
  ["Requester", "SingleLine"],
  ["Referrer", "SingleLine"],
  ["Requested_WorkProgram", "SingleLine"],
  ["Farm", "SingleLine"],
  ["Role", "SingleLine"],
  ["Rate", "Number"],
  ["Requested_Arrival", "DateTime"],
  ["First_Name", "SingleLine"],
  ["Last_Name", "SingleLine"],
  ["Phone_Number", "SingleLine"],
  ["Email", "SingleLine"],
  ["Flight_Number", "SingleLine"],
  ["Flight_Carrier", "SingleLine"],
  ["Flight_Origin", "SingleLine"],
  ["Flight_Destination", "SingleLine"],
  ["Flight_Date", "DateTime"],
  ["TransferGroupID", "SingleLine"],
  ["Gender", "SingleLine"],
];
const TRANSFER_GROUP_COLUMNS = [
  ["TransferGroupID", "SingleLine"],
  ["TransferType", "SingleLine"],
  ["Business", "SingleLine"],
  ["Slots", "Number"],
  ["StartDate", "Date"],
  ["EndDate", "Date"],
];

function createBridge(failingFieldId, userRole = "", options = {}) {
  const writes = [];
  const addedSets = [];
  const deletedSets = [];
  const messageListeners = [];
  const outputRows = [{}, ...(options.outputRows ?? [])].map((row) => ({ ...row }));
  const inputRows = (options.inputRows ?? [{
    Employee_Number: "100",
    Request_Status: "Requested",
    Requester: "Original Requester",
    Requested_WorkProgram: "Canadian",
    Farm: "South",
    Role: "Field Hand",
    Rate: "17.50",
    Requested_Arrival: { dateStr: "2027-01-03" },
    First_Name: "Input",
    Last_Name: "Worker",
    Phone_Number: "555-0101",
    Email: "input@example.test",
    Flight_Date: { dateStr: "2027-01-04", timeStr: "09:00:00 AM" },
    Gender: "F",
  }]).map((row) => ({ ...row }));
  const transferInputRows = (options.transferInputRows ?? [{}])
    .map((row) => ({ ...row }));
  const transferOutputRows = (options.transferOutputRows ?? [{}])
    .map((row) => ({ ...row }));
  const outputColumns = OUTPUT_COLUMNS.map(([label, type], index) => ({
    label: options.outputLabelOverrides?.[label] ?? label,
    type: options.outputTypeOverrides?.[label] ?? type,
    fieldId: 2110 + index,
  }));
  const inputColumns = OUTPUT_COLUMNS.map(([label, type], index) => ({
    label: options.inputLabelOverrides?.[label] ?? label,
    type: options.inputTypeOverrides?.[label] ?? type,
    fieldId: 1900 + index,
  }));
  const transferInputColumns = TRANSFER_GROUP_COLUMNS.map(([label, type], index) => ({
    label,
    type: options.transferDateTypeOverrides?.[label] ?? type,
    fieldId: 2340 + index,
  }));
  const transferOutputColumns = TRANSFER_GROUP_COLUMNS.map(([label, type], index) => ({
    label,
    type: options.transferDateTypeOverrides?.[label] ?? type,
    fieldId: 2410 + index,
  }));
  const records = (rows, columns) => rows.map((row) =>
    Object.fromEntries(columns.map(({ label, type, fieldId }) => [
      `field-${fieldId}`,
      {
        fieldId,
        settings: {
          label,
          attributeName: label.replace(/[^a-z0-9]/gi, ""),
          componentType: type,
        },
        data: row[label] ?? "",
      },
    ])),
  );
  const outputFieldLabels = new Map(
    outputColumns.map(({ label, fieldId }) => [fieldId, label]),
  );
  const transferOutputFieldLabels = new Map(
    transferOutputColumns.map(({ label, fieldId }) => [fieldId, label]),
  );
  let failureUsed = false;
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
      onLookupDone() {},
      getFieldValues({ fieldId }) {
        if (fieldId === 110) return userRole;
        if (fieldId === 171) return "Test User";
        if (fieldId === 150) return options.actionedSections ?? [];
        if (fieldId === 190) return records(inputRows, inputColumns);
        if (fieldId === 211) return records(outputRows, outputColumns);
        if (fieldId === 234) return records(transferInputRows, transferInputColumns);
        if (fieldId === 241) return records(transferOutputRows, transferOutputColumns);
        if (fieldId === 124 && options.employeeWorkprogramRows) {
          return records(options.employeeWorkprogramRows, [
            { label: "EmployeeNumber", fieldId: 1241 },
            { label: "Workprogram", fieldId: 1242 },
          ]);
        }
        const startupFields = {
          93: [9301, "EmployeeNumber"],
          186: [187, "EmployeeNumber"],
          123: [1231, "EmployeeNumber"],
          124: [1241, "EmployeeNumber"],
          111: [1111, "Worksite"],
        };
        if (startupFields[fieldId]) {
          const [componentId, label] = startupFields[fieldId];
          return [{
            field: {
              fieldId: componentId,
              settings: { label, attributeName: label, componentType: "SingleLine" },
              data: fieldId === 186 ? "101" : "",
            },
          }];
        }
        return "";
      },
      async addSet(selector, count) {
        addedSets.push({ ...selector, count });
        const destination = selector.fieldId === 241
          ? transferOutputRows
          : outputRows;
        for (let index = 0; index < count; index++) destination.push({});
        return { success: true };
      },
      async setFieldValues(selector, value) {
        assert.ok(Number.isInteger(selector.fieldId), "Undefined output field ID");
        writes.push({ ...selector, value: JSON.parse(JSON.stringify(value)) });
        if (selector.fieldId === options.failedResponseFieldId) {
          return { success: false, error: "Rejected by test" };
        }
        if (
          selector.fieldId === failingFieldId &&
          (!options.failOnce || !failureUsed)
        ) {
          failureUsed = true;
          throw new Error("Write failed");
        }
        const label = outputFieldLabels.get(selector.fieldId) ??
          transferOutputFieldLabels.get(selector.fieldId);
        const destination = transferOutputFieldLabels.has(selector.fieldId)
          ? transferOutputRows
          : outputRows;
        if (options.ignoreClearFieldId === selector.fieldId &&
            (value === "" || (value && (value.dateStr === "" || value.dateStr === "1900-01-01")))) {
          return { success: true };
        }
        if (label) destination[selector.index][label] = value;
        return { success: true };
      },
      async deleteSet(selector, ...indices) {
        deletedSets.push({ ...selector, indices });
        const destination = selector.fieldId === 241
          ? transferOutputRows
          : outputRows;
        for (const index of indices.sort((left, right) => right - left)) {
          destination.splice(index, 1);
        }
        return { success: true };
      },
    },
  });
  vm.runInContext(source, context);
  context.__bridgeConstants = vm.runInContext(
    "({ FIELD_IDS, DATA_COMPONENTS })",
    context,
  );
  return {
    context,
    writes,
    addedSets,
    deletedSets,
    outputRows,
    transferInputRows,
    transferOutputRows,
    messageListeners,
    outputColumns,
    transferOutputColumns,
  };
}

const outputFieldId = (label) =>
  OUTPUT_COLUMNS.find(([columnLabel]) => columnLabel === label) &&
  2110 + OUTPUT_COLUMNS.findIndex(([columnLabel]) => columnLabel === label);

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

test("HR flight saves add one output set with dynamically discovered fields", async () => {
  const bridge = createBridge();
  const changes = { employeeRequests: { requests: [request] } };
  const operation = bridge.context.getSaveOperation("hr-flight", changes);
  const result = await bridge.context.writeSaveComponents(changes, operation);

  assert.equal(result.components.employeeRequests, 1);
  assert.deepEqual(bridge.addedSets, [{ fieldId: 211, count: 1 }]);
  assert.deepEqual(
    bridge.writes.map(({ fieldId, index, value }) => ({
      label: OUTPUT_COLUMNS[fieldId - 2110][0],
      index,
      value,
    })),
    [
      { label: "Employee_Number", index: 1, value: "101" },
      { label: "Request_Status", index: 1, value: "Flight Booked" },
      { label: "Requester", index: 1, value: "Test User" },
      { label: "Farm", index: 1, value: "North" },
      { label: "Role", index: 1, value: "Field Hand" },
      { label: "Rate", index: 1, value: 18 },
      {
        label: "Requested_Arrival",
        index: 1,
        value: { ...request.Preferred_Arrival_By, timeStr: "" },
      },
      { label: "Flight_Number", index: 1, value: "AC123" },
      { label: "Flight_Carrier", index: 1, value: "Air Canada" },
      { label: "Flight_Origin", index: 1, value: "YVR" },
      { label: "Flight_Destination", index: 1, value: "YLW" },
      { label: "Flight_Date", index: 1, value: request.Flight_DateTime },
    ],
  );
  assert.deepEqual(bridge.deletedSets, []);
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
    await bridge.context.writeSaveComponents(changes, operation);

    assert.deepEqual(
      bridge.writes
        .filter(({ fieldId }) =>
          [outputFieldId("Rate"), outputFieldId("Role")].includes(fieldId)
        )
        .map(({ fieldId, index, value }) => ({
          label: OUTPUT_COLUMNS[fieldId - 2110][0],
          index,
          value,
        })),
      [
        { label: "Role", index: 1, value: "Field Hand" },
      ],
    );
    assert.equal(bridge.outputRows[1].Rate, undefined);
    assert.deepEqual(bridge.deletedSets, []);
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

test("resubmitting a refused employee updates the requester and clears the previous rate", async () => {
  for (const role of ["Manager", "SeniorManager"]) {
    for (const existingOutput of [false, true]) {
      const previous = {
        Employee_Number: "100",
        Request_Status: "Management Refusal",
        Requester: "Previous Manager",
        Role: "Field Hand",
        Rate: 20,
      };
      const bridge = createBridge(undefined, role, {
        inputRows: [previous],
        outputRows: existingOutput ? [previous] : [],
      });
      const normalized = bridge.context.normalizeSaveRequest(
        "employeeRequests",
        {
          Employee_Number: "100",
          Request_Status: role === "SeniorManager" ? "Approved" : "Requested",
          Requester: "Test User",
          Role: "Field Hand",
          Rate: "",
        },
        0,
        3,
        new Map(),
        new Map([["100", 20]]),
        role,
      );
      await bridge.context.appendEmployeeRequestsToOutputTable([normalized]);
      assert.equal(bridge.outputRows[1].Requester, "Test User");
      assert.equal(bridge.outputRows[1].Rate ?? "", "");
      assert.equal(
        bridge.outputRows[1].Request_Status,
        role === "SeniorManager" ? "Approved" : "Requested",
      );
    }
  }
});

test("SeniorManager decisions without a requester change preserve the previous rate", () => {
  const bridge = createBridge(undefined, "SeniorManager");
  const normalized = bridge.context.normalizeSaveRequest(
    "employeeRequests",
    { Employee_Number: "100", Request_Status: "Approved", Role: "Field Hand", Rate: "" },
    0,
    3,
    new Map(),
    new Map([["100", 20]]),
    "SeniorManager",
  );
  assert.equal(normalized.Rate, 20);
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
  ["Manager", "Requested"],
  ["HR", "Requested"],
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

test("pending-worker updates retain negative IDs and write Gender with flight data", async () => {
  const bridge = createBridge(undefined, "HR", { inputRows: [{
    Employee_Number: "-1",
    Request_Status: "Approved",
    Farm: "North",
    Role: "Field Hand",
    Requested_WorkProgram: "Temporary (SAWP-MEX)",
    Gender: "M",
  }] });
  const { changes } = bridge.context.normalizeSaveComponents({
    schemaVersion: 3,
    changes: { employeeRequests: { requests: [{
      ...request, Employee_Number: "-1", Gender: "F",
      WorkProgram: "Temporary (SAWP-MEX)",
    }] } },
  });
  const operation = bridge.context.getSaveOperation("pending-flight", changes);
  const saved = await bridge.context.writeSaveComponents(changes, operation);
  assert.equal(saved.components.employeeRequests, 1);
  assert.deepEqual(bridge.addedSets, [{ fieldId: 211, count: 1 }]);
  assert.equal(bridge.outputRows[1].Employee_Number, "-1");
  assert.equal(bridge.outputRows[1].Gender, "F");
  assert.equal(bridge.outputRows[1].Flight_Number, "AC123");
  assert.equal(bridge.outputRows[1].Request_Status, "Flight Booked");
  assert.deepEqual(bridge.deletedSets, []);
});

test("HR may clear pending-worker Gender while Manager saves preserve it", () => {
  const source = new Map([["-1", {
    Worksite: "North", Role: "Field Hand", WorkProgram: "Temporary", Gender: "F",
  }]]);
  const pending = { Employee_Number: "-1", Gender: "" };
  for (const [role, expected] of [["HR", ""], ["Manager", "F"]]) {
    const bridge = createBridge(undefined, role);
    const result = bridge.context.normalizeSaveRequest(
      "employeeRequests", pending, 0, 3, source, new Map(), role,
    );
    assert.equal(result.Gender, expected);
  }
});

test("failed output writes roll back the newly added set", async () => {
  const bridge = createBridge(outputFieldId("Flight_Destination"));
  await assert.rejects(
    bridge.context.appendEmployeeRequestsToOutputTable([request]),
    /Write failed/,
  );
  assert.deepEqual(bridge.deletedSets, [{ fieldId: 211, indices: [1] }]);
  assert.equal(bridge.outputRows.length, 1);
});

test("LFForm setter failure responses trigger rollback rather than success", async () => {
  const bridge = createBridge(undefined, "", {
    failedResponseFieldId: outputFieldId("Flight_Destination"),
  });
  await assert.rejects(
    bridge.context.appendEmployeeRequestsToOutputTable([request]),
    /LFForm setFieldValues\(flightdestination\) failed: Rejected by test/,
  );
  assert.deepEqual(bridge.deletedSets, [{ fieldId: 211, indices: [1] }]);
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
  assert.equal(normalized.Status, "Requested");
});

test("additional-worker No Preference work program is written to the output set", async () => {
  const bridge = createBridge(undefined, "Manager");
  const worker = bridge.context.normalizeAdditionalWorkerRequest({
    Employee_Number: "-1", Worksite: "North", Role: "Field Hand",
    WorkProgram: "No Preference",
  }, 0, 3);
  await bridge.context.appendAdditionalWorkerRequestsToOutputTable([worker]);
  assert.equal(bridge.outputRows[1].Requested_WorkProgram, "No Preference");
});

test("nonblank Rate values are written as numbers", async () => {
  const bridge = createBridge();
  await bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "101",
    Rate: "18.25",
  }]);

  const rateWrite = bridge.writes.find(
    ({ fieldId }) => fieldId === outputFieldId("Rate"),
  );
  assert.equal(rateWrite.value, 18.25);
  assert.equal(typeof rateWrite.value, "number");
});

test("save summaries hide zero rates without hiding nonzero rates", () => {
  const bridge = createBridge();
  const worker = { Employee_Number: "-1", FirstName: "Alex", LastName: "Example", Worksite: "North" };
  for (const rate of [0, "0", "0.00", "0e+4"]) {
    assert.doesNotMatch(bridge.context.buildSaveSummary([{ ...worker, Rate: rate }]), /Rate:/);
  }
  assert.match(bridge.context.buildSaveSummary([{ ...worker, Rate: "0.25" }]), /Rate: 0\.25/);
});

test("negative rates are rejected for every save component before form writes", () => {
  const bridge = createBridge(undefined, "SeniorManager");
  const cases = [
    ["employeeRequests", { Employee_Number: "100", Request_Status: "Requested", Role: "Field Hand", Rate: "-0.01" }],
    ["additionalWorkers", { Employee_Number: "-1", Worksite: "North", Role: "Field Hand", WorkProgram: "Canadian", Rate: "-1" }],
    ["approvals", { Employee_Number: "100", Status: "Approved", Rate: "-1e2" }],
  ];
  for (const [component, row] of cases) {
    assert.throws(() => bridge.context.normalizeSaveComponents({
      schemaVersion: 3, changes: { [component]: { requests: [row] } },
    }), /negative rates are not allowed/);
  }
  assert.deepEqual(bridge.writes, []);
});

test("negative rates inherited from input are rejected before output writes", async () => {
  const bridge = createBridge(undefined, "SeniorManager", {
    inputRows: [{ Employee_Number: "100", Request_Status: "Requested", Rate: -3 }],
  });
  await assert.rejects(bridge.context.writeApprovalDecisionsToOutputTable([{
    Employee_Number: "100", Status: "Approved",
  }]), /negative rates are not allowed/);
  assert.deepEqual(bridge.writes, []);
  assert.deepEqual(bridge.addedSets, []);
});

test("explicit blank flight dates write a placeholder while other optional fields stay blank", async () => {
  const bridge = createBridge();
  await bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "101",
    Rate: "",
    Requested_Arrival: "",
    Flight_DateTime: "",
  }]);

  assert.equal(bridge.outputRows[1].Rate, undefined);
  assert.equal(bridge.outputRows[1].Requested_Arrival, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.outputRows[1].Flight_Date)), {
    dateStr: "1900-01-01", timeStr: "12:00:00 PM",
  });
  assert.ok(bridge.writes.some(({ fieldId, value }) =>
    fieldId === outputFieldId("Flight_Date") &&
    value.dateStr === "1900-01-01" && value.timeStr === "12:00:00 PM"));
});

test("repeated saves clear nonblank numeric and DateTime fields", async () => {
  const bridge = createBridge(undefined, "HR", { outputRows: [{
    Employee_Number: "100", Rate: 18,
    Requested_Arrival: { dateStr: "2027-01-03" },
    Flight_Date: { dateStr: "2027-01-04", timeStr: "09:00:00 AM" },
  }] });
  const clear = {
    Employee_Number: "100", Rate: "", Requested_Arrival: "", Flight_DateTime: "",
  };
  await bridge.context.appendEmployeeRequestsToOutputTable([clear]);
  assert.equal(bridge.outputRows[1].Rate, "");
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.outputRows[1].Requested_Arrival)), {
    dateStr: "", timeStr: "",
  });
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.outputRows[1].Flight_Date)), {
    dateStr: "1900-01-01", timeStr: "12:00:00 PM",
  });
  const writeCount = bridge.writes.length;
  await bridge.context.appendEmployeeRequestsToOutputTable([clear]);
  assert.equal(bridge.writes.length, writeCount);
});

test("placeholder flight dates read as blank", () => {
  const bridge = createBridge(undefined, "HR", { outputRows: [{
    Employee_Number: "100",
    Flight_Date: { dateStr: "1900-01-01", timeStr: "12:00:00 PM" },
  }] });
  const { outputTable } = bridge.context.readOutputSetTables();
  assert.equal(outputTable.rows[1].Flight_Date, "");
});

test("completed travel writes blank flight fields to new and existing output sets", async () => {
  const flight = {
    Flight_Number: "AC123", Flight_Carrier: "Air Canada",
    Flight_Origin: "YVR", Flight_Destination: "YLW",
    Flight_Date: { dateStr: "2027-01-04", timeStr: "09:00:00 AM" },
  };
  for (const status of ["Arrived", "Home"]) {
    for (const existing of ["new", "blank", "flight"]) {
      const bridge = createBridge(undefined, "HR", {
        inputRows: [{ Employee_Number: "100", Request_Status: "Flight Booked", ...flight }],
        outputRows: existing === "new" ? [] : [{
          Employee_Number: "100", Request_Status: "Flight Booked",
          ...(existing === "flight" ? flight : {}),
        }],
      });
      await bridge.context.appendEmployeeRequestsToOutputTable([{
        Employee_Number: "100", Request_Status: status, Flight_Number: "",
        Flight_Carrier: "", Flight_Origin: "", Flight_Destination: "", Flight_DateTime: "",
      }]);
      const output = bridge.outputRows[1];
      assert.equal(output.Request_Status, status);
      for (const field of ["Flight_Number", "Flight_Carrier", "Flight_Origin", "Flight_Destination"]) {
        assert.equal(output[field] ?? "", "", `${status} ${existing}: ${field}`);
      }
      assert.deepEqual(JSON.parse(JSON.stringify(output.Flight_Date)), {
        dateStr: "1900-01-01", timeStr: "12:00:00 PM",
      });
    }
  }
});

test("ignored placeholder writes to new or blank output rows fail and roll back", async () => {
  for (const existing of [false, true]) {
    const bridge = createBridge(undefined, "HR", {
      ignoreClearFieldId: outputFieldId("Flight_Date"),
      outputRows: existing ? [{ Employee_Number: "100", Request_Status: "Flight Booked" }] : [],
    });
    await assert.rejects(bridge.context.appendEmployeeRequestsToOutputTable([{
      Employee_Number: "100", Request_Status: "Arrived", Flight_DateTime: "",
    }]), /Laserfiche did not clear output field flightdate/);
    if (existing) {
      assert.equal(bridge.outputRows[1].Request_Status, "Flight Booked");
    } else {
      assert.equal(bridge.outputRows.length, 1);
    }
  }
});

test("failed flight updates restore the stored date placeholder", async () => {
  const placeholder = { dateStr: "1900-01-01", timeStr: "12:00:00 PM" };
  const bridge = createBridge(outputFieldId("Flight_Number"), "HR", {
    failOnce: true,
    outputRows: [{
      Employee_Number: "100", Request_Status: "Arrived", Flight_Date: placeholder,
    }],
  });
  await assert.rejects(bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "100", Request_Status: "Return Flight Booked", Flight_Number: "AC456",
    Flight_DateTime: { dateStr: "2027-01-05", timeStr: "09:00:00 AM" },
  }]), /Write failed/);
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.outputRows[1].Flight_Date)), placeholder);
  assert.equal(bridge.outputRows[1].Request_Status, "Arrived");
});

test("ignored numeric or DateTime clears fail and roll back other writes", async () => {
  for (const [label, clear] of [
    ["Rate", { Rate: "" }],
    ["Flight_Date", { Flight_DateTime: "" }],
  ]) {
    const bridge = createBridge(undefined, "HR", {
      ignoreClearFieldId: outputFieldId(label),
      outputRows: [{
        Employee_Number: "100", Request_Status: "Approved", Rate: 18,
        Flight_Date: { dateStr: "2027-01-04", timeStr: "09:00:00 AM" },
      }],
    });
    await assert.rejects(bridge.context.appendEmployeeRequestsToOutputTable([{
      Employee_Number: "100", Request_Status: "Flight Booked", ...clear,
    }]), /Laserfiche did not clear output field/);
    assert.equal(bridge.outputRows[1].Request_Status, "Approved");
  }
});

test("ignored flight text clears fail and roll back the completed status", async () => {
  const bridge = createBridge(undefined, "HR", {
    ignoreClearFieldId: outputFieldId("Flight_Number"),
    outputRows: [{
      Employee_Number: "100", Request_Status: "Flight Booked", Flight_Number: "AC123",
    }],
  });
  await assert.rejects(bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "100", Request_Status: "Arrived", Flight_Number: "",
  }]), /Laserfiche did not clear output field flightnumber/);
  assert.equal(bridge.outputRows[1].Request_Status, "Flight Booked");
  assert.equal(bridge.outputRows[1].Flight_Number, "AC123");
});

test("new worker rows receive unique T IDs and remain removable by local IDs", async () => {
  const bridge = createBridge();
  const worker = bridge.context.normalizeAdditionalWorkerRequest(
    {
      Employee_Number: "-2",
      Worksite: "North",
      Role: "Field Hand",
      WorkProgram: "Canadian",
      FirstName: "Ava",
      LastName: "Worker",
      Referrer: "Test User",
      PhoneNumber: "555-0102",
    },
    0,
    3,
  );
  await bridge.context.appendAdditionalWorkerRequestsToOutputTable([worker]);

  assert.equal(bridge.outputRows[1].Employee_Number, "T1");
  assert.equal(bridge.outputRows[1].Request_Status, "Requested");
  assert.equal(bridge.outputRows[1].Requester, "Test User");
  await bridge.context.appendAdditionalWorkerRequestsToOutputTable([worker]);
  assert.equal(bridge.addedSets.length, 1);
  assert.equal(bridge.outputRows[1].Employee_Number, "T1");
  assert.equal(await bridge.context.removeTemporaryWorkerRows(["-2"]), 1);
  assert.deepEqual(bridge.deletedSets, [{ fieldId: 211, indices: [1] }]);
  assert.equal(bridge.outputRows.length, 1);
});

test("HR flight edits preserve existing Requester and TransferGroupID", async () => {
  const bridge = createBridge(undefined, "HR", {
    outputRows: [{
      Employee_Number: "100",
      Requester: "Original Requester",
      TransferGroupID: "Keep",
      Flight_Number: "OLD",
    }],
  });
  await bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "100",
    Flight_Number: "AC456",
    Flight_DateTime: { dateStr: "2027-01-05", timeStr: "11:30:00 AM" },
  }]);

  assert.deepEqual(bridge.addedSets, []);
  assert.equal(bridge.outputRows[1].Employee_Number, "100");
  assert.equal(bridge.outputRows[1].Requester, "Original Requester");
  assert.equal(bridge.outputRows[1].TransferGroupID, "Keep");
  assert.equal(bridge.outputRows[1].Flight_Number, "AC456");
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.outputRows[1].Flight_Date)), {
    dateStr: "2027-01-05",
    timeStr: "11:30:00 AM",
  });
});

test("first upsert of an input employee carries forward original fields", async () => {
  const bridge = createBridge();
  await bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "100",
    Flight_Number: "AC456",
  }]);

  assert.equal(bridge.outputRows[1].Requester, "Original Requester");
  assert.equal(bridge.outputRows[1].Request_Status, "Requested");
  assert.equal(bridge.outputRows[1].Farm, "South");
  assert.equal(bridge.outputRows[1].Role, "Field Hand");
  assert.equal(bridge.outputRows[1].Gender, "F");
  assert.equal(bridge.outputRows[1].Flight_Number, "AC456");
});

test("employee payload placeholders do not erase input-only request fields", async () => {
  const bridge = createBridge(undefined, "HR", { inputRows: [{
    Employee_Number: "100", Referrer: "Keep Referrer", Requested_WorkProgram: "Requested",
    First_Name: "Input", Last_Name: "Worker", Phone_Number: "555-0101",
    Email: "input@example.test", Gender: "F", TransferGroupID: "G1",
  }] });
  await bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "100", Workprogram: "Actual", Referrer: "", FirstName: "",
    LastName: "", PhoneNumber: "", Email: "", Gender: "", Flight_Number: "AC456",
  }]);
  const output = bridge.outputRows[1];
  assert.equal(output.Requested_WorkProgram, "Requested");
  assert.equal(output.Referrer, "Keep Referrer");
  assert.equal(output.First_Name, "Input");
  assert.equal(output.Last_Name, "Worker");
  assert.equal(output.Phone_Number, "555-0101");
  assert.equal(output.Email, "input@example.test");
  assert.equal(output.Gender, "F");
  assert.equal(output.TransferGroupID, "G1");
});

test("failed upserts restore changed values on existing sets", async () => {
  const bridge = createBridge(outputFieldId("Flight_Number"), "HR", {
    failOnce: true,
    outputRows: [{
      Employee_Number: "100",
      Request_Status: "Requested",
      Flight_Number: "OLD",
      Requester: "Original Requester",
    }],
  });
  await assert.rejects(
    bridge.context.appendEmployeeRequestsToOutputTable([{
      Employee_Number: "100",
      Request_Status: "Flight Booked",
      Flight_Number: "NEW",
    }]),
    /Write failed/,
  );

  assert.equal(bridge.outputRows[1].Request_Status, "Requested");
  assert.equal(bridge.outputRows[1].Flight_Number, "OLD");
  assert.deepEqual(bridge.addedSets, []);
  assert.deepEqual(bridge.deletedSets, []);
});

test("blank template remains while removals shift later set indexes", async () => {
  const bridge = createBridge();
  const worker = (Employee_Number) => ({
    Employee_Number,
    Worksite: "North",
    Role: "Field Hand",
    WorkProgram: "Canadian",
  });
  await bridge.context.appendAdditionalWorkerRequestsToOutputTable([
    worker("-1"),
    worker("-2"),
  ]);
  assert.equal(bridge.outputRows[0].Employee_Number, undefined);
  assert.equal(bridge.outputRows[1].Employee_Number, "T1");
  assert.equal(bridge.outputRows[2].Employee_Number, "T2");

  await bridge.context.removeTemporaryWorkerRows(["-1"]);
  assert.equal(bridge.outputRows.length, 2);
  assert.equal(bridge.outputRows[0].Employee_Number, undefined);
  assert.equal(bridge.outputRows[1].Employee_Number, "T2");
  await bridge.context.removeTemporaryWorkerRows(["-2"]);
  assert.equal(bridge.outputRows.length, 1);
  assert.deepEqual(bridge.deletedSets, [
    { fieldId: 211, indices: [1] },
    { fieldId: 211, indices: [1] },
  ]);
});

test("negative employee updates prefer Request_Status over legacy Status", async () => {
  const bridge = createBridge();
  const normalized = bridge.context.normalizeSaveRequest(
    "employeeRequests",
    {
      Employee_Number: "-7",
      Request_Status: "Flight Booked",
      Status: "Pending",
      Worksite: "North",
      Role: "Field Hand",
      WorkProgram: "Canadian",
    },
    0,
    3,
    new Map(),
    new Map(),
    "HR",
  );
  await bridge.context.appendEmployeeRequestsToOutputTable([normalized]);

  assert.equal(bridge.outputRows[1].Employee_Number, "-7");
  assert.equal(bridge.outputRows[1].Request_Status, "Flight Booked");
});

test("approvals upsert the full input row and restore decisions from output sets", async () => {
  const bridge = createBridge();
  const changes = {
    approvals: {
      requests: [{ Employee_Number: "100", Status: "Approved" }],
    },
  };
  const operation = bridge.context.getSaveOperation("approval-1", changes);
  await bridge.context.writeSaveComponents(changes, operation);

  assert.equal(bridge.outputRows[1].Employee_Number, "100");
  assert.equal(bridge.outputRows[1].Request_Status, "Approved");
  assert.equal(bridge.outputRows[1].Requester, "Original Requester");
  assert.equal(bridge.outputRows[1].Farm, "South");
  assert.equal(bridge.outputRows[1].Gender, "F");
  assert.deepEqual(
    JSON.parse(JSON.stringify(bridge.context.readApprovalState())),
    { decisions: { 100: "Approved" }, rates: { 100: "17.5" } },
  );
});

test("approval rates support updates, explicit clears, and omission for employees and pending workers", async () => {
  for (const employeeNumber of ["100", "-2"]) {
    const bridge = createBridge(undefined, "SeniorManager", {
      inputRows: [{
        Employee_Number: employeeNumber, Request_Status: "Requested",
        Requester: "Other Manager", Referrer: "Referral", Rate: 17,
        Role: "Field Hand", Farm: "North",
      }],
    });
    const normalize = (request) => bridge.context.normalizeSaveRequest(
      "approvals", request, 0, 3, undefined, undefined, "SeniorManager",
    );
    assert.throws(
      () => normalize({ Employee_Number: employeeNumber, Status: "Approved", Rate: "Infinity" }),
      /valid number or blank/,
    );
    await bridge.context.writeApprovalDecisionsToOutputTable([
      normalize({ Employee_Number: employeeNumber, Status: "Approved", Rate: " 21.25 " }),
    ]);
    assert.equal(bridge.outputRows[1].Rate, 21.25);
    assert.equal(bridge.outputRows[1].Referrer, "Referral");
    await bridge.context.writeApprovalDecisionsToOutputTable([
      normalize({ Employee_Number: employeeNumber, Status: "Management Refusal" }),
    ]);
    assert.equal(bridge.outputRows[1].Rate, 21.25);
    await bridge.context.writeApprovalDecisionsToOutputTable([
      normalize({ Employee_Number: employeeNumber, Status: "Approved", Rate: "" }),
    ]);
    assert.equal(bridge.outputRows[1].Rate, "");
    const state = JSON.parse(JSON.stringify(bridge.context.readApprovalState()));
    assert.equal(state.rates[employeeNumber], "");
    assert.equal(state.decisions[employeeNumber], "Approved");
    await bridge.context.writeApprovalDecisionsToOutputTable([
      normalize({ Employee_Number: employeeNumber, Status: "Approved", Rate: "0" }),
    ]);
    assert.equal(bridge.outputRows[1].Rate, 0);
  }
});

test("approval upserts preserve output changes made by another component", async () => {
  const bridge = createBridge(undefined, "SeniorManager");
  await bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "100", Farm: "Changed", Rate: "19",
  }]);
  await bridge.context.writeApprovalDecisionsToOutputTable([{
    Employee_Number: "100", Status: "Approved", Rate: "23",
  }]);
  assert.equal(bridge.outputRows[1].Farm, "Changed");
  assert.equal(bridge.outputRows[1].Rate, 23);
  assert.equal(bridge.outputRows[1].Request_Status, "Approved");
});

test("a failed approval rate write rolls back its decision and preserves the prior rate", async () => {
  const bridge = createBridge(outputFieldId("Rate"), "SeniorManager", {
    failOnce: true,
    outputRows: [{
      Employee_Number: "100", Request_Status: "Requested", Rate: 17,
    }],
  });
  await assert.rejects(bridge.context.writeApprovalDecisionsToOutputTable([{
    Employee_Number: "100", Status: "Approved", Rate: "22",
  }]), /Write failed/);
  assert.equal(bridge.outputRows[1].Request_Status, "Requested");
  assert.equal(bridge.outputRows[1].Rate, 17);
});

test("set schemas require exact labels and matching Number/DateTime types", () => {
  const mismatchedLabels = createBridge(undefined, "", {
    outputLabelOverrides: { Gender: "Sex" },
  });
  assert.throws(
    () => mismatchedLabels.context.readOutputEmployeeNumbers(),
    /exactly matching column labels and component types/,
  );

  const mismatchedType = createBridge(undefined, "", {
    inputTypeOverrides: { Rate: "SingleLine" },
  });
  assert.throws(
    () => mismatchedType.context.readManagementRows(),
    /must have component type Number/,
  );
});

test("work-program typo label maps dynamically when both set roots match", async () => {
  const bridge = createBridge(undefined, "", {
    inputLabelOverrides: { Requested_WorkProgram: "Requested_WorkProgra" },
    outputLabelOverrides: { Requested_WorkProgram: "Requested_WorkProgra" },
  });
  await bridge.context.appendEmployeeRequestsToOutputTable([{
    Employee_Number: "-1",
    WorkProgram: "Seasonal",
  }]);

  assert.equal(bridge.outputRows[1].Requested_WorkProgra, "Seasonal");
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

test("Do Not Hire reads employee numbers from root 186 metadata", () => {
  const bridge = createBridge();
  const { DATA_COMPONENTS } = bridge.context.__bridgeConstants;
  assert.equal(DATA_COMPONENTS.doNotHireList.table, 186);
  assert.deepEqual(
    JSON.parse(JSON.stringify(bridge.context.readDoNotHireEmployeeNumbers())),
    ["101"],
  );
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
  await bridge.context.writeSaveComponents(changes, operation);
  const writeCount = bridge.writes.length;

  const retry = bridge.context.getSaveOperation("retry-1", changes);
  await bridge.context.writeSaveComponents(changes, retry);
  assert.equal(bridge.writes.length, writeCount);
  assert.equal(bridge.addedSets.length, 1);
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

test("HR initialization loads transfer groups joined to employee transfer IDs", () => {
  const bridge = createBridge(undefined, "HR", {
    inputRows: [{
      Employee_Number: "100",
      Request_Status: "Arrived",
      TransferGroupID: "spring-1",
    }],
    transferInputRows: [{
      TransferGroupID: "spring-1",
      TransferType: "Spring",
      Business: "North Farm",
      Slots: 2,
      StartDate: "2027-03-01",
      EndDate: "2027-04-01",
    }],
  });
  const payload = bridge.context.buildInitialDataPackage("HR");

  assert.deepEqual(
    JSON.parse(JSON.stringify(payload.data.tabs.transfers)),
    {
      groups: [{
        TransferGroupID: "spring-1",
        TransferType: "Spring",
        Business: "North Farm",
        Slots: 2,
        StartDate: "2027-03-01",
        EndDate: "2027-04-01",
      }],
      assignments: [{
        Employee_Number: "100",
        TransferGroupID: "spring-1",
      }],
    },
  );
})

test("join saves honor selected real and anonymous field sources", async () => {
  const bridge = createBridge(undefined, "HR", {
    inputRows: [
      {
        Employee_Number: "100",
        Farm: "Real Farm",
        Role: "Real Role",
        Email: "real@example.test",
      },
      {
        Employee_Number: "-200",
        Request_Status: "Requested",
        Farm: "Anonymous Farm",
        Email: "anonymous@example.test",
      },
    ],
  });
  const { changes } = bridge.context.normalizeSaveComponents({
    schemaVersion: 3,
    changes: {
      join: {
        requests: [{
          Employee_Number: "100",
          Anonymous_Employee_Number: "-200",
          Merge_Field_Sources: {
            Farm: "anonymous",
            Role: "anonymous",
            Email: "employee",
          },
        }],
      },
    },
  });
  const operation = bridge.context.getSaveOperation("join-save", changes);
  const result = await bridge.context.writeSaveComponents(changes, operation);

  assert.equal(result.components.join, 1);
  assert.equal(bridge.outputRows[1].Employee_Number, "100");
  assert.equal(bridge.outputRows[1].Farm, "Anonymous Farm");
  assert.equal(bridge.outputRows[1].Role, "Real Role");
  assert.equal(bridge.outputRows[1].Email, "real@example.test");
  assert.equal(bridge.outputRows[2].Employee_Number, "-200");
  assert.equal(bridge.outputRows[2].Request_Status, "Join");
});

test("join locks work program to the real employee while keeping flights selectable", async () => {
  for (const source of ["employee", "anonymous"]) {
    const bridge = createBridge(undefined, "HR", {
      employeeWorkprogramRows: [{
        EmployeeNumber: "100",
        Workprogram: "Canadian",
      }],
      inputRows: [
        {
          Employee_Number: "100",
          Requested_WorkProgram: "",
          Flight_Number: "AC100",
          Flight_Carrier: "Air Canada",
          Flight_Date: { dateStr: "2027-03-01", timeStr: "09:30:00 AM" },
        },
        {
          Employee_Number: "-200",
          Requested_WorkProgram: "LMIA",
          Flight_Number: "WS200",
          Flight_Carrier: "WestJet",
          Flight_Date: { dateStr: "2027-04-02", timeStr: "11:45:00 AM" },
        },
      ],
    });
    const { changes } = bridge.context.normalizeSaveComponents({
      schemaVersion: 3,
      changes: {
        join: {
          requests: [{
            Employee_Number: "100",
            Anonymous_Employee_Number: "-200",
            Merge_Field_Sources: {
              Requested_WorkProgram: source,
              Flight_Number: source,
              Flight_Carrier: source,
              Flight_DateTime: source,
            },
          }],
        },
      },
    });
    const operation = bridge.context.getSaveOperation(`join-flight-${source}`, changes);
    await bridge.context.writeSaveComponents(changes, operation);
    const real = bridge.outputRows.find((row) => row.Employee_Number === "100");
    const useEmployee = source === "employee";
    assert.equal(real.Requested_WorkProgram, "Canadian");
    assert.equal(real.Flight_Number, useEmployee ? "AC100" : "WS200");
    assert.equal(real.Flight_Carrier, useEmployee ? "Air Canada" : "WestJet");
    assert.equal(real.Flight_Date.dateStr, useEmployee ? "2027-03-01" : "2027-04-02");
    assert.equal(real.Flight_Date.timeStr, useEmployee ? "09:30:00 AM" : "11:45:00 AM");
    assert.equal(real.Request_Status, "Join");
  }
});

test("join does not copy an anonymous work program when the real program is blank", async () => {
  const bridge = createBridge(undefined, "HR", {
    inputRows: [
      { Employee_Number: "100", Requested_WorkProgram: "" },
      { Employee_Number: "-200", Requested_WorkProgram: "LMIA" },
    ],
  });
  const changes = {
    join: {
      requests: [{
        Employee_Number: "100",
        Anonymous_Employee_Number: "-200",
        Merge_Field_Sources: { Requested_WorkProgram: "anonymous" },
      }],
    },
  };
  const operation = bridge.context.getSaveOperation("join-blank-program", changes);
  await bridge.context.writeSaveComponents(changes, operation);
  const real = bridge.outputRows.find((row) => row.Employee_Number === "100");
  assert.equal(real.Requested_WorkProgram, "");
  assert.equal(real.Request_Status, "Join");
});

test("transfer saves write group output rows and employee TransferGroupID links", async () => {
  const bridge = createBridge(undefined, "HR", {
    actionedSections: ["Flight"],
    inputRows: [{
      Employee_Number: "100",
      Request_Status: "Arrived",
      TransferGroupID: "",
    }],
    employeeWorkprogramRows: [{
      EmployeeNumber: "100",
      Workprogram: "Temporary (SAWP-MEX)",
    }],
  });
  const rawChanges = {
    transfers: {
      requests: [],
      groups: [{
        TransferGroupID: "spring-1",
        TransferType: "Spring",
        Business: "North Farm",
        Slots: 1,
        StartDate: "2027-03-01",
        EndDate: "2027-04-01",
      }],
      assignments: [{
        Employee_Number: "100",
        TransferGroupID: "spring-1",
      }],
    },
  };
  const { changes } = bridge.context.normalizeSaveComponents({
    schemaVersion: 3,
    changes: rawChanges,
  });
  const operation = bridge.context.getSaveOperation("transfer-save", changes);
  const result = await bridge.context.writeSaveComponents(changes, operation);
  await bridge.context.updateActionedSectionsAfterSave("HR", changes, result.components);

  assert.equal(result.components.transfers, 2);
  assert.deepEqual(bridge.writes.find(({ fieldId }) => fieldId === 150).value, {
    value: ["Flight", "Transfer"],
    otherChoiceValue: ["Rehire", "ManagerHireRequest", "Approval", "Join"],
  });
  assert.deepEqual(bridge.addedSets, [
    { fieldId: 241, count: 1 },
    { fieldId: 211, count: 1 },
  ]);
  assert.deepEqual(bridge.transferOutputRows[1], {
    TransferGroupID: "spring-1",
    TransferType: "Spring",
    Business: "North Farm",
    Slots: 1,
    StartDate: "2027-03-01",
    EndDate: "2027-04-01",
  });
  assert.equal(bridge.outputRows[1].TransferGroupID, "spring-1");
  assert.equal(bridge.outputRows[1].Request_Status, "Transfer - Returning");
})

test("Season End assignments set Not Returning status and removals restore Arrived", async () => {
  const bridge = createBridge(undefined, "HR", {
    inputRows: [
      { Employee_Number: "100", Request_Status: "Arrived", TransferGroupID: "season-1" },
      { Employee_Number: "101", Request_Status: "Arrived", TransferGroupID: "" },
    ],
  });
  const changes = {
    transfers: {
      requests: [],
      groups: [{
        TransferGroupID: "season-1",
        TransferType: "Season End",
        Business: "North Farm",
        Slots: 2,
        StartDate: "2027-09-01",
        EndDate: "",
      }],
      assignments: [
        { Employee_Number: "100", TransferGroupID: "season-1" },
        { Employee_Number: "101", TransferGroupID: "" },
      ],
    },
  };
  const normalized = bridge.context.normalizeSaveComponents({
    schemaVersion: 3,
    changes,
  });
  assert.deepEqual(
    JSON.parse(JSON.stringify(normalized.changes.transfers.assignments)),
    [
      { Employee_Number: "100", TransferGroupID: "season-1", Request_Status: "Transfer - Not Returning" },
      { Employee_Number: "101", TransferGroupID: "", Request_Status: "Arrived" },
    ],
  );
});

test("transfer DateTime fields receive the Laserfiche dateStr value shape", async () => {
  const bridge = createBridge(undefined, "HR", {
    transferDateTypeOverrides: {
      StartDate: "DateTime",
      EndDate: "DateTime",
    },
  });
  const { changes } = bridge.context.normalizeSaveComponents({
    schemaVersion: 3,
    changes: {
      transfers: {
        requests: [],
        groups: [{
          TransferGroupID: "spring-1",
          TransferType: "Spring",
          Business: "North Farm",
          Slots: 1,
          StartDate: "2027-03-01",
          EndDate: "2027-04-01",
        }],
        assignments: [],
      },
    },
  });
  const operation = bridge.context.getSaveOperation("transfer-date-shape", changes);
  await bridge.context.writeSaveComponents(changes, operation);

  assert.deepEqual(JSON.parse(JSON.stringify(bridge.transferOutputRows[1].StartDate)), {
    dateStr: "2027-03-01",
  });
  assert.deepEqual(JSON.parse(JSON.stringify(bridge.transferOutputRows[1].EndDate)), {
    dateStr: "2027-04-01",
  });
})

test("removed input transfer groups are persisted as explicit Deleted tombstones", async () => {
  const bridge = createBridge(undefined, "HR", {
    transferInputRows: [{
      TransferGroupID: "old-group",
      TransferType: "Season End",
      Business: "South Farm",
      Slots: 1,
      StartDate: "2027-09-01",
      EndDate: "",
    }],
  });
  const rawChanges = {
    transfers: {
      requests: [],
      groups: [],
      assignments: [],
    },
  };
  const { changes } = bridge.context.normalizeSaveComponents({
    schemaVersion: 3,
    changes: rawChanges,
  });
  const operation = bridge.context.getSaveOperation("transfer-delete", changes);
  const result = await bridge.context.writeSaveComponents(changes, operation);
  await bridge.context.updateActionedSectionsAfterSave("HR", changes, result.components);

  assert.equal(bridge.transferOutputRows[1].TransferGroupID, "old-group");
  assert.equal(bridge.transferOutputRows[1].TransferType, "Deleted");
  assert.deepEqual(bridge.writes.find(({ fieldId }) => fieldId === 150).value.value, ["Transfer"]);
})

test("assignment-only transfer changes mark Transfer and later saves preserve it", async () => {
  const group = {
    TransferGroupID: "spring-1",
    TransferType: "Spring",
    Business: "North Farm",
    Slots: 1,
    StartDate: "2027-03-01",
    EndDate: "2027-04-01",
  };
  const bridge = createBridge(undefined, "HR", {
    inputRows: [{ Employee_Number: "100", Request_Status: "Arrived", TransferGroupID: "spring-1" }],
    transferInputRows: [group],
  });
  const { changes } = bridge.context.normalizeSaveComponents({
    schemaVersion: 3,
    changes: {
      transfers: {
        requests: [],
        groups: [group],
        assignments: [{ Employee_Number: "100", TransferGroupID: "" }],
      },
    },
  });
  const operation = bridge.context.getSaveOperation("assignment-only", changes);
  const result = await bridge.context.writeSaveComponents(changes, operation);

  assert.equal(result.components.transfers, 1);
  await bridge.context.updateActionedSectionsAfterSave("HR", changes, result.components);
  assert.deepEqual(bridge.writes.at(-1).value.value, ["Transfer"]);

  const subsequentSave = createBridge(undefined, "HR", { actionedSections: ["Transfer"] });
  await subsequentSave.context.updateActionedSectionsAfterSave("HR", {
    employeeRequests: { requests: [{ Employee_Number: "100" }] },
  }, { employeeRequests: 1 });
  assert.deepEqual(subsequentSave.writes.at(-1).value.value, ["Flight", "Transfer"]);

  const writeCount = subsequentSave.writes.length;
  await subsequentSave.context.updateActionedSectionsAfterSave("HR", {}, { transfers: 0 });
  assert.equal(subsequentSave.writes.length, writeCount);
})

test("a rejected Transfer actioned update fails the save step", async () => {
  const bridge = createBridge(undefined, "HR", { failedResponseFieldId: 150 });
  await assert.rejects(
    bridge.context.updateActionedSectionsAfterSave("HR", {}, { transfers: 1 }),
    /setFieldValues\(Sections_Actioned\) failed: Rejected by test/,
  );
})

test("transfer save validation accounts for unchanged employee links", () => {
  const bridge = createBridge(undefined, "HR", {
    inputRows: [
      { Employee_Number: "100", Request_Status: "Arrived", TransferGroupID: "full-group" },
      { Employee_Number: "101", Request_Status: "Arrived", TransferGroupID: "" },
    ],
    employeeWorkprogramRows: [
      { EmployeeNumber: "100", Workprogram: "Temporary (SAWP-MEX)" },
      { EmployeeNumber: "101", Workprogram: "Temporary (SAWP-MEX)" },
    ],
    transferInputRows: [{
      TransferGroupID: "full-group",
      TransferType: "Spring",
      Business: "North Farm",
      Slots: 1,
      StartDate: "2027-03-01",
      EndDate: "2027-04-01",
    }],
  });

  assert.throws(
    () => bridge.context.normalizeSaveComponents({
      schemaVersion: 3,
      changes: {
        transfers: {
          requests: [],
          groups: [{
            TransferGroupID: "full-group",
            TransferType: "Spring",
            Business: "North Farm",
            Slots: 1,
            StartDate: "2027-03-01",
            EndDate: "2027-04-01",
          }],
          assignments: [{
            Employee_Number: "101",
            TransferGroupID: "full-group",
          }],
        },
      },
    }),
    /more assignments than Slots allow/,
  );
})

test("transfer save rejects new assignments for employees who are not Arrived SAWP workers", () => {
  const bridge = createBridge(undefined, "HR", {
    inputRows: [{ Employee_Number: "101", Request_Status: "Requested" }],
    employeeWorkprogramRows: [{
      EmployeeNumber: "101",
      Workprogram: "Temporary (SAWP-MEX)",
    }],
  });

  assert.throws(
    () => bridge.context.normalizeSaveComponents({
      schemaVersion: 3,
      changes: {
        transfers: {
          requests: [],
          groups: [{
            TransferGroupID: "spring-1",
            TransferType: "Spring",
            Business: "North Farm",
            Slots: 1,
            StartDate: "2027-03-01",
            EndDate: "2027-04-01",
          }],
          assignments: [{
            Employee_Number: "101",
            TransferGroupID: "spring-1",
          }],
        },
      },
    }),
    /must be Arrived and have an eligible SAWP Work Program/,
  );
})

test("transfer group initialization applies output updates and Deleted tombstones", () => {
  const bridge = createBridge(undefined, "HR", {
    transferInputRows: [
      {
        TransferGroupID: "edited",
        TransferType: "Spring",
        Business: "Old Farm",
        Slots: 1,
        StartDate: "2027-03-01",
        EndDate: "2027-04-01",
      },
      {
        TransferGroupID: "removed",
        TransferType: "Season End",
        Business: "South Farm",
        Slots: 1,
        StartDate: "2027-09-01",
        EndDate: "",
      },
    ],
    transferOutputRows: [
      {
        TransferGroupID: "edited",
        TransferType: "Spring",
        Business: "New Farm",
        Slots: 2,
        StartDate: "2027-03-01",
        EndDate: "2027-04-01",
      },
      {
        TransferGroupID: "removed",
        TransferType: "Deleted",
        Business: "",
        Slots: "",
        StartDate: "",
        EndDate: "",
      },
    ],
  });
  const groups = bridge.context.readTransferGroupRows();

  assert.deepEqual(
    JSON.parse(JSON.stringify(groups)),
    [{
      TransferGroupID: "edited",
      TransferType: "Spring",
      Business: "New Farm",
      Slots: 2,
      StartDate: "2027-03-01",
      EndDate: "2027-04-01",
    }],
  );
})
