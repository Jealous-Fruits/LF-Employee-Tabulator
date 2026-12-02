const FIELD_IDS = Object.freeze({
  employeeTable: 93,
  employeeTableReady: 97,
  employeePii: 123,
  employeePiiReady: 128,
  employeeWorkprograms: 124,
  employeeWorkprogramsReady: 129,
  accommodations: 134,
  flight: {
    employeeNumber: 100,
    number: 101,
    carrier: 102,
    origin: 103,
    destination: 104,
    date: 105,
    request_status: 107,
    requested_arrival: 108,
    farm: 109,
  },
  request: {
    role: 110,
    farmTable: 112,
    outputTable: 71,
    output: {
      employeeNumber: 72,
      fullName: 73,
      status: 74,
      farm: 75,
      preferredArrival: 76,
      flightNumber: 77,
      carrier: 113,
      origin: 114,
      destination: 115,
      flightDateTime: 116,
      phoneNumber: 118,
      email: 119,
      newHireName: 120,
      workprogram: 132,
      referrer: 133,
    },
    flightStatus: 107,
    flightFarm: 109,
    requestedArrival: 108,
  },
});

const MESSAGE_SCHEMA_VERSION = 2;
const DATA_COMPONENTS = Object.freeze({
  employeeTable: { valueFieldId: FIELD_IDS.employeeTable, readyFieldId: FIELD_IDS.employeeTableReady },
  employeePii: { valueFieldId: FIELD_IDS.employeePii, readyFieldId: FIELD_IDS.employeePiiReady },
  employeeWorkprograms: { valueFieldId: FIELD_IDS.employeeWorkprograms, readyFieldId: FIELD_IDS.employeeWorkprogramsReady },
  accommodations: { valueFieldId: FIELD_IDS.accommodations, readyFieldId: FIELD_IDS.accommodations },
  flightTable: {
    valueFieldIds: [
      FIELD_IDS.flight.employeeNumber,
      FIELD_IDS.flight.number,
      FIELD_IDS.flight.carrier,
      FIELD_IDS.flight.origin,
      FIELD_IDS.flight.destination,
      FIELD_IDS.flight.date,
      FIELD_IDS.request.flightStatus,
      FIELD_IDS.request.flightFarm,
      FIELD_IDS.request.requestedArrival,
    ],
    readyFieldId: FIELD_IDS.flight.number,
  },
  worksites: { valueFieldId: FIELD_IDS.request.farmTable, readyFieldId: FIELD_IDS.request.farmTable },
  role: { valueFieldId: FIELD_IDS.request.role, readyFieldId: FIELD_IDS.request.role },
});
const TAB_DEFINITIONS = Object.freeze({
  employeeRequests: { roles: ["HR", "Manager"], saveEnabled: true },
  additionalWorkers: { roles: ["HR", "Manager"], saveEnabled: true },
  flightEntry: { roles: ["HR"], saveEnabled: false },
  accommodationOverview: { roles: ["HR", "Manager"], saveEnabled: false },
});

function debounce(func, delay = 500) {
  let timeoutId;

  return function (...args) {
    // 1. Clear any existing timer to reset the delay window
    clearTimeout(timeoutId);

    // 2. Set a new timer to execute the function after the delay
    timeoutId = setTimeout(() => {
      func.apply(this, args);
    }, delay);
  };
}

function toTabulatorData(input) {
  const records = Array.isArray(input) ? input : [input];

  const componentsByRow = records.map((record) =>
    Object.values(record ?? {}).filter(
      (item) =>
        item &&
        typeof item === "object" &&
        item.settings?.label &&
        Object.hasOwn(item, "data"),
    ),
  );

  const columnMap = new Map();

  for (const components of componentsByRow) {
    for (const component of components) {
      const { label, attributeName } = component.settings;
      const field = attributeName || label;

      if (!columnMap.has(field)) {
        columnMap.set(field, { title: label, field });
      }
    }
  }

  const columns = [...columnMap.values()];
  const rows = componentsByRow.map((components) => {
    const row = Object.fromEntries(columns.map(({ field }) => [field, ""]));

    for (const component of components) {
      const field =
        component.settings.attributeName || component.settings.label;
      row[field] = component.data ?? "";
    }

    return row;
  });

  return { columns, rows };
}

const TABULATOR_ORIGIN = "https://jealous-fruits.github.io";
const SUBMIT_STATUS_FIELD = Object.freeze({ variableName: "Submit_Status" });
const SAVE_SUMMARY_FIELD = Object.freeze({ fieldId: 122 });
let tabulatorWindow = null;
let helloTimer = null;
let roleReady = false;
let initialDataSent = false;
let helloScanLogged = false;
let saveInProgress = false;
let submissionBlocked = false;
let pendingReviewRequests = [];
let legacySaveSequence = 0;
const receivedDataComponents = new Set();
const completedSaveOperations = new Map();

function isSubmitStatusTrue() {
  const fieldValue = LFForm.getFieldValues(SUBMIT_STATUS_FIELD);
  const value = Array.isArray(fieldValue) ? fieldValue[0] : fieldValue;
  if (value && typeof value === "object") {
    return String(value.data ?? value.value ?? value.label ?? "")
      .trim()
      .toLowerCase() === "true";
  }
  return value === true || String(value ?? "").trim().toLowerCase() === "true";
}

async function setSubmissionStatus(allowed) {
  const expectedValue = allowed ? "True" : "False";
  await LFForm.setFieldValues(SUBMIT_STATUS_FIELD, expectedValue);
  if (isSubmitStatusTrue() !== allowed) {
    throw new Error(`Submit_Status did not update to ${expectedValue}.`);
  }
}

function verifyTabulatorSubmissionState() {
  const targetWindow = tabulatorWindow;
  if (!targetWindow) return Promise.resolve({ allowed: true });

  return new Promise((resolve) => {
    let timeoutId;
    const finish = (result) => {
      window.removeEventListener("message", handleMessage);
      clearTimeout(timeoutId);
      resolve(result);
    };
    const handleMessage = (event) => {
      if (event.origin !== TABULATOR_ORIGIN || event.source !== targetWindow) {
        return;
      }
      if (event.data?.type === "employee-tabulator:submission-ready") {
        finish({ allowed: true });
      } else if (event.data?.type === "employee-tabulator:submission-blocked") {
        finish({
          allowed: false,
          message: String(event.data.message || "Save pending employee request changes before submitting."),
        });
      }
    };

    window.addEventListener("message", handleMessage);
    timeoutId = window.setTimeout(() => {
      console.error("[LF bridge] timed out checking employee request changes before submission");
      finish({
        allowed: false,
        message: "Could not verify employee request changes. Wait for the employee page to respond, then submit again.",
      });
    }, 2000);

    try {
      targetWindow.postMessage(
        { type: "employee-tabulator:submission-check" },
        TABULATOR_ORIGIN,
      );
    } catch (error) {
      console.error("[LF bridge] could not check employee request changes before submission", error);
      finish({
        allowed: false,
        message: "Could not verify employee request changes. Reload the employee page, then submit again.",
      });
    }
  });
}

LFForm.onFormSubmission(async () => {
  let submissionAllowed = false;
  try {
    submissionAllowed = !submissionBlocked && isSubmitStatusTrue();
  } catch (error) {
    console.error("[LF bridge] could not verify submission status", error);
  }
  if (!submissionAllowed) {
    return {
      error: "Employee request data has not finished saving. Wait for the save to complete before submitting.",
    };
  }

  const tabulatorState = await verifyTabulatorSubmissionState();
  if (!tabulatorState.allowed) {
    return { error: tabulatorState.message };
  }
});

console.info("[LF bridge] script started", {
  origin: window.location.origin,
  parentFrameCount: window.parent.frames.length,
});

function readTableColumn(fieldId) {
  const value = LFForm.getFieldValues({ fieldId });
  if (Array.isArray(value)) return value;
  return value == null ? [] : [value];
}

function readFlightRows() {
  const fields = {
    Employee_Number: readTableColumn(FIELD_IDS.flight.employeeNumber),
    Flight_Number: readTableColumn(FIELD_IDS.flight.number),
    Flight_Carrier: readTableColumn(FIELD_IDS.flight.carrier),
    Flight_Origin: readTableColumn(FIELD_IDS.flight.origin),
    Flight_Destination: readTableColumn(FIELD_IDS.flight.destination),
    Flight_Date: readTableColumn(FIELD_IDS.flight.date),
    Request_Status: readTableColumn(FIELD_IDS.request.flightStatus),
    Farm: readTableColumn(FIELD_IDS.request.flightFarm),
    Requested_Arrival: readTableColumn(FIELD_IDS.request.requestedArrival),
  };
  const rowCount = Math.max(
    0,
    ...Object.values(fields).map((values) => values.length),
  );

  return Array.from({ length: rowCount }, (_, index) =>
    Object.fromEntries(
      Object.entries(fields).map(([field, values]) => [
        field,
        values[index] ?? "",
      ]),
    ),
  );
}

function readEmployeeRows() {
  const employeeTable = LFForm.getFieldValues({
    fieldId: FIELD_IDS.employeeTable,
  });
  return toTabulatorData(employeeTable).rows.map((row) => ({
    Employee_Number: tableValue(row, [
      "Employee_Number",
      "EmployeeNumber",
      "employeenumber",
      "employeeNumber",
      "Employee Number",
    ]),
    FullName: row.FullName ?? "",
    Status: row.Status ?? "",
  }));
}

function tableValue(row, names) {
  for (const name of names) {
    if (!Object.hasOwn(row, name)) continue;
    const value = row[name];
    if (value != null && String(value).trim()) return value;
  }
  return "";
}

function tableComponentValue(record, fieldId) {
  if (!record || typeof record !== "object") return "";
  const component = Object.values(record).find(
    (item) =>
      item &&
      typeof item === "object" &&
      Number(item.fieldId) === fieldId &&
      Object.hasOwn(item, "data"),
  );
  return component?.data ?? "";
}

function normalizeEmployeeNumber(value) {
  return String(value ?? "").trim();
}

function readEmployeePiiRows() {
  const rawValues = LFForm.getFieldValues({ fieldId: FIELD_IDS.employeePii });
  const rows = toTabulatorData(rawValues).rows;
  return rows.map((row) => ({
    Employee_Number: tableValue(row, [
      "Employee_Number",
      "EmployeeNumber",
      "employeenumber",
      "employeeNumber",
      "Employee Number",
    ]),
    Birthdate: tableValue(row, [
      "Birthdate",
      "BirthDate",
      "birthdate",
      "Birth date",
      "Birth_Date",
    ]),
  }));
}

function readEmployeeWorkprogramRows() {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.employeeWorkprograms,
  });
  const rows = toTabulatorData(rawValues).rows;
  return rows.map((row) => ({
    Employee_Number: tableValue(row, [
      "Employee_Number",
      "EmployeeNumber",
      "employeenumber",
      "employeeNumber",
      "Employee Number",
    ]),
    Workprogram: tableValue(row, [
      "Workprogram",
      "WorkProgram",
      "workprogram",
      "Work Program",
    ]),
  }));
}

function readAccommodationRows() {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.accommodations,
  });
  const records = Array.isArray(rawValues)
    ? rawValues
    : rawValues == null
      ? []
      : [rawValues];
  return records.map((record) => ({
    UnitID: tableComponentValue(record, 135),
    Property_Name: tableComponentValue(record, 136),
    Accommodation_Name: tableComponentValue(record, 137),
    Type: tableComponentValue(record, 138),
    Address: tableComponentValue(record, 139),
    Status: tableComponentValue(record, 140),
    Ownership: tableComponentValue(record, 141),
    Rental_Start: tableComponentValue(record, 143),
    Rental_End: tableComponentValue(record, 144),
    Units: tableComponentValue(record, 145),
    Rooms: tableComponentValue(record, 146),
    Approved_Capacity: tableComponentValue(record, 147),
  }));
}

function joinEmployeeDetails(employees, includeBirthdate) {
  const birthdatesByEmployee = new Map();
  if (includeBirthdate) {
    for (const row of readEmployeePiiRows()) {
      const employeeNumber = normalizeEmployeeNumber(row.Employee_Number);
      if (employeeNumber) {
        birthdatesByEmployee.set(employeeNumber, row.Birthdate);
      }
    }
  }

  const workprogramsByEmployee = new Map();
  for (const row of readEmployeeWorkprogramRows()) {
    const employeeNumber = normalizeEmployeeNumber(row.Employee_Number);
    if (!employeeNumber || !String(row.Workprogram ?? "").trim()) continue;
    workprogramsByEmployee.set(employeeNumber, row.Workprogram);
  }

  return employees.map((employee) => {
    const employeeNumber = normalizeEmployeeNumber(employee.Employee_Number);
    return {
      ...employee,
      Workprogram: workprogramsByEmployee.get(employeeNumber) ?? "",
      ...(includeBirthdate
        ? { Birthdate: birthdatesByEmployee.get(employeeNumber) ?? "" }
        : {}),
    };
  });
}

function readUserRole() {
  if (!FIELD_IDS.request.role) return "";
  const roleValue = LFForm.getFieldValues({
    fieldId: FIELD_IDS.request.role,
  });
  const value = Array.isArray(roleValue) ? roleValue[0] : roleValue;
  if (value && typeof value === "object") {
    return String(value.data ?? value.value ?? value.label ?? "").trim();
  }
  return String(value ?? "").trim();
}

function buildSharedData() {
  const farmValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.request.farmTable,
  });
  const worksites = [
    ...new Set(
      (Array.isArray(farmValues) ? farmValues : [farmValues])
        .map((farm) => {
          if (typeof farm === "string") return farm.trim();
          if (!farm || typeof farm !== "object") return "";
          return String(
            farm.Farm ??
              farm.Farm_Name ??
              farm.Name ??
              farm.data ??
              farm.value ??
              "",
          ).trim();
        })
        .filter(Boolean),
    ),
  ];

  return { worksites };
}

function buildEmployeeRequestsTabData(role) {
  const employees = joinEmployeeDetails(readEmployeeRows(), role === "HR");
  return {
    employees,
    flights: readFlightRows(),
  };
}

function buildAdditionalWorkersTabData() {
  return {};
}

function buildFlightEntryTabData() {
  return {};
}

function buildAccommodationOverviewTabData() {
  return { accommodations: readAccommodationRows() };
}

function buildTabsData(role) {
  const tabs = {
    employeeRequests: buildEmployeeRequestsTabData(role),
    additionalWorkers: buildAdditionalWorkersTabData(),
    accommodationOverview: buildAccommodationOverviewTabData(),
  };
  if (role === "HR") {
    tabs.flightEntry = buildFlightEntryTabData();
  }
  return tabs;
}

function buildInitialDataPackage(role) {
  const shared = buildSharedData();
  const tabs = buildTabsData(role);
  const employeeRequests = tabs.employeeRequests;
  return {
    type: "employee-tabulator:init",
    schemaVersion: MESSAGE_SCHEMA_VERSION,
    data: {
      role,
      shared,
      tabs,
      // Keep these aliases while the iframe and form script are deployed separately.
      Role: role,
      employees: employeeRequests.employees,
      worksites: shared.worksites,
      flights: employeeRequests.flights,
    },
  };
}

function requiredDataComponents(role) {
  return Object.entries(DATA_COMPONENTS)
    .filter(([name]) => name !== "employeePii" || role === "HR")
    .map(([name]) => ({ name, ...DATA_COMPONENTS[name] }));
}

function markDataComponentReceived(name) {
  if (receivedDataComponents.has(name)) return;
  receivedDataComponents.add(name);
  console.info("[LF bridge] received data component", {
    component: name,
    ...DATA_COMPONENTS[name],
  });
}

function sendDataToTabulator() {
  if (!tabulatorWindow || initialDataSent) return;
  const role = readUserRole();
  if (role) markDataComponentReceived("role");
  if (!role && !roleReady) return;

  const requiredNames = requiredDataComponents(role).map(({ name }) => name);
  if (requiredNames.some((name) => !receivedDataComponents.has(name))) return;

  const payload = buildInitialDataPackage(role);
  tabulatorWindow.postMessage(payload, TABULATOR_ORIGIN);
  initialDataSent = true;
  console.info("[LF bridge] initial data package sent", {
    components: Object.keys(payload.data.tabs),
    employeeCount: payload.data.employees.length,
    worksiteCount: payload.data.worksites.length,
    flightCount: payload.data.flights.length,
    accommodationCount:
      payload.data.tabs.accommodationOverview.accommodations.length,
  });
}

const startupRole = readUserRole();
console.info("[LF bridge] required data components", {
  role: startupRole || "pending",
  components: startupRole
    ? requiredDataComponents(startupRole)
    : {
      HR: requiredDataComponents("HR"),
      Manager: requiredDataComponents("Manager"),
    },
});
if (startupRole) markDataComponentReceived("role");

function requestTextOrDefault(value, fallback) {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function requestDateTime(value) {
  const source = value && typeof value === "object" ? value : null;
  const rawDate = source ? source.dateStr : value;
  const dateStr = String(rawDate ?? "")
    .split("T")[0]
    .trim();
  return {
    dateStr: dateStr || "1900-01-01",
    ...(dateStr && source?.timeStr ? { timeStr: String(source.timeStr) } : {}),
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function summaryDateTime(value) {
  const source = value && typeof value === "object" ? value : null;
  const date = String(source?.dateStr ?? value ?? "").trim();
  const time = String(source?.timeStr ?? "").trim();
  return [date, time].filter(Boolean).join(" ");
}

function buildSaveSummary(requests) {
  const employeeSummaries = [];
  const specificNewHireSummaries = [];
  const anonymousNewHiresByFarm = new Map();

  for (const rawRequest of requests) {
    const request = rawRequest ?? {};
    const employeeNumber = String(request.Employee_Number ?? "").trim();
    const isNewHire = Number(employeeNumber) < 0;
    const name = String(request.FullName ?? "").trim();
    const phoneNumber = String(request.PhoneNumber ?? "").trim();
    const email = String(request.Email ?? "").trim();
    const farm = requestTextOrDefault(request.Farm, "Unspecified farm");

    if (isNewHire && !name && !phoneNumber && !email) {
      anonymousNewHiresByFarm.set(
        farm,
        (anonymousNewHiresByFarm.get(farm) ?? 0) + 1,
      );
      continue;
    }

    const details = [
      `Status: ${requestTextOrDefault(request.Request_Status, "Cancel")}`,
      `Farm: ${farm}`,
    ];

    if (isNewHire) {
      if (phoneNumber) details.push(`Phone: ${phoneNumber}`);
      if (email) details.push(`Email: ${email}`);
      specificNewHireSummaries.push(
        `<li><strong>${escapeHtml(name || "New hire (contact provided)")}</strong> — ${details
          .map(escapeHtml)
          .join("; ")}</li>`,
      );
      continue;
    }

    const preferredArrival = summaryDateTime(request.Preferred_Arrival_By);
    if (preferredArrival) {
      details.push(`Preferred arrival/departure: ${preferredArrival}`);
    }

    const flightDateTime = summaryDateTime(request.Flight_DateTime);
    const flightDetails = [
      `Number: ${requestTextOrDefault(request.Flight_Number, "TBD")}`,
      request.Flight_Carrier ? `Carrier: ${request.Flight_Carrier}` : "",
      request.Flight_Origin || request.Flight_Destination
        ? `Route: ${request.Flight_Origin || "?"} to ${request.Flight_Destination || "?"}`
        : "",
      flightDateTime ? `Date/time: ${flightDateTime}` : "",
    ].filter(Boolean);
    details.push(`Flight: ${flightDetails.join("; ")}`);

    const employeeName = String(request.FullName ?? "").trim();
    employeeSummaries.push(
      `<li><strong>Employee #${escapeHtml(employeeNumber || "unknown")}${employeeName ? ` — ${escapeHtml(employeeName)}` : ""}</strong> — ${details
        .map(escapeHtml)
        .join("; ")}</li>`,
    );
  }

  const anonymousNewHireCount = [...anonymousNewHiresByFarm.values()]
    .reduce((total, count) => total + count, 0);
  const newHireCount = specificNewHireSummaries.length + anonymousNewHireCount;
  const anonymousNewHireSummaries = [...anonymousNewHiresByFarm.entries()]
    .map(([farm, count]) => {
      const hireLabel = count === 1 ? "new hire" : "new hires";
      return `<li>${count} ${hireLabel} requested for ${escapeHtml(farm)}</li>`;
    });
  const employeeSection = employeeSummaries.length
    ? `<h4>Employee requests</h4><ul>${employeeSummaries.join("")}</ul>`
    : "";
  const specificNewHireSection = specificNewHireSummaries.length
    ? `<h4>Specific New Worker Requests</h4><ul>${specificNewHireSummaries.join("")}</ul>`
    : "";
  const anonymousNewHireSection = anonymousNewHireSummaries.length
    ? `<h4>Unspecified New Worker Requests</h4><ul>${anonymousNewHireSummaries.join("")}</ul>`
    : "";

  return `<h3>Review pending changes</h3><p>${employeeSummaries.length} employee request(s) and ${newHireCount} new hire(s) are pending submission. Verify these details before submitting the form.</p>${employeeSection}${specificNewHireSection}${anonymousNewHireSection}`;
}

async function writeSaveSummary(content) {
  await LFForm.changeFieldSettings(SAVE_SUMMARY_FIELD, { content });
}

async function setOutputFieldValue(fieldName, fieldId, index, value) {
  try {
    await LFForm.setFieldValues({ fieldId, index }, value);
  } catch (error) {
    console.error("[LF bridge] failed to set output field", {
      fieldName,
      fieldId,
      index,
      rowNumber: index + 1,
      error,
    });
    throw error;
  }
}

function normalizeSaveComponents(message) {
  const role = readUserRole();
  if (role !== "HR" && role !== "Manager") {
    throw new Error("Cannot save requests without a recognized user role.");
  }
  if (
    message.schemaVersion != null &&
    message.schemaVersion !== MESSAGE_SCHEMA_VERSION
  ) {
    throw new Error(`Unsupported save schema version: ${message.schemaVersion}.`);
  }

  if (message.changes && typeof message.changes === "object") {
    const allowedComponents = Object.entries(TAB_DEFINITIONS)
      .filter(([, definition]) =>
        definition.saveEnabled && definition.roles.includes(role),
      )
      .map(([name]) => name);
    const unknownComponents = Object.keys(message.changes)
      .filter((name) => !allowedComponents.includes(name));
    if (unknownComponents.length) {
      throw new Error(
        `Save contains unavailable component(s): ${unknownComponents.join(", ")}.`,
      );
    }

    const changes = {};
    for (const name of allowedComponents) {
      const component = message.changes[name] ?? { requests: [] };
      if (!component || typeof component !== "object" ||
        !Array.isArray(component.requests)) {
        throw new Error(`Save component "${name}" must contain a requests array.`);
      }
      changes[name] = {
        requests: component.requests.map((request) => {
          if (!request || typeof request !== "object" || Array.isArray(request)) {
            throw new Error(`Save component "${name}" contains an invalid request.`);
          }
          return { ...request };
        }),
      };
    }

    return { role, changes };
  }

  if (Array.isArray(message.requests)) {
    const changes = {
      employeeRequests: { requests: [] },
      additionalWorkers: { requests: [] },
    };
    for (const request of message.requests) {
      if (!request || typeof request !== "object" || Array.isArray(request)) {
        throw new Error("Legacy save contains an invalid request.");
      }
      const component = Number(request.Employee_Number) < 0
        ? "additionalWorkers"
        : "employeeRequests";
      changes[component].requests.push({ ...request });
    }
    return { role, changes };
  }

  throw new Error("Save message must contain tab-keyed changes or legacy requests.");
}

function getSaveOperation(operationId, changes) {
  const fingerprint = JSON.stringify(changes);
  const existing = completedSaveOperations.get(operationId);
  if (existing) {
    if (existing.fingerprint !== fingerprint) {
      throw new Error("A save operation ID cannot be reused with different changes.");
    }
    return existing;
  }

  const operation = {
    fingerprint,
    completedComponents: new Map(),
    result: null,
  };
  completedSaveOperations.set(operationId, operation);
  return operation;
}

async function appendEmployeeRequestsToOutputTable(requests) {
  if (requests.length === 0) return 0;

  const existingEmployeeNumbers = LFForm.getFieldValues({
    fieldId: FIELD_IDS.request.output.employeeNumber,
  });
  const firstIndex = Array.isArray(existingEmployeeNumbers)
    ? existingEmployeeNumbers.length
    : existingEmployeeNumbers == null || existingEmployeeNumbers === ""
      ? 0
      : 1;

  await LFForm.addRow(
    { fieldId: FIELD_IDS.request.outputTable },
    requests.length,
  );

  const fieldWrites = [];
  for (let offset = 0; offset < requests.length; offset++) {
    const request = requests[offset] ?? {};
    const index = firstIndex + offset;
    const newHireName = Number(request.Employee_Number) < 0
      ? String(request.FullName ?? "")
      : "";
    fieldWrites.push(
      setOutputFieldValue(
        "employeeNumber",
        FIELD_IDS.request.output.employeeNumber,
        index,
        String(request.Employee_Number ?? ""),
      ),
      setOutputFieldValue(
        "status",
        FIELD_IDS.request.output.status,
        index,
        requestTextOrDefault(request.Request_Status, "Cancel"),
      ),
      setOutputFieldValue(
        "farm",
        FIELD_IDS.request.output.farm,
        index,
        requestTextOrDefault(request.Farm, "TBD"),
      ),
      setOutputFieldValue(
        "preferredArrival",
        FIELD_IDS.request.output.preferredArrival,
        index,
        requestDateTime(request.Preferred_Arrival_By),
      ),
      setOutputFieldValue(
        "flightNumber",
        FIELD_IDS.request.output.flightNumber,
        index,
        requestTextOrDefault(request.Flight_Number, "TBD"),
      ),
      setOutputFieldValue(
        "carrier",
        FIELD_IDS.request.output.carrier,
        index,
        String(request.Flight_Carrier ?? ""),
      ),
      setOutputFieldValue(
        "origin",
        FIELD_IDS.request.output.origin,
        index,
        String(request.Flight_Origin ?? ""),
      ),
      setOutputFieldValue(
        "destination",
        FIELD_IDS.request.output.destination,
        index,
        String(request.Flight_Destination ?? ""),
      ),
      setOutputFieldValue(
        "flightDateTime",
        FIELD_IDS.request.output.flightDateTime,
        index,
        requestDateTime(request.Flight_DateTime),
      ),
      setOutputFieldValue(
        "phoneNumber",
        FIELD_IDS.request.output.phoneNumber,
        index,
        String(request.PhoneNumber ?? ""),
      ),
      setOutputFieldValue(
        "email",
        FIELD_IDS.request.output.email,
        index,
        String(request.Email ?? ""),
      ),
      setOutputFieldValue(
        "newHireName",
        FIELD_IDS.request.output.newHireName,
        index,
        newHireName,
      ),
      setOutputFieldValue(
        "workprogram",
        FIELD_IDS.request.output.workprogram,
        index,
        String(request.Workprogram ?? ""),
      ),
      setOutputFieldValue(
        "referrer",
        FIELD_IDS.request.output.referrer,
        index,
        String(request.Referrer ?? ""),
      ),
    );
  }

  const writeResults = await Promise.allSettled(fieldWrites);
  const failedWrite = writeResults.find((result) => result.status === "rejected");
  if (failedWrite) {
    const rollbackFailures = [];
    for (let index = firstIndex + requests.length - 1; index >= firstIndex; index--) {
      try {
        await LFForm.deleteRow(
          { fieldId: FIELD_IDS.request.outputTable },
          index,
        );
      } catch (error) {
        rollbackFailures.push({ index, error });
      }
    }
    if (rollbackFailures.length) {
      console.error("[LF bridge] failed to roll back incomplete output rows", {
        firstIndex,
        rowCount: requests.length,
        rollbackFailures,
      });
      throw new AggregateError(
        [failedWrite.reason, ...rollbackFailures.map(({ error }) => error)],
        "Output writes failed and incomplete rows could not be fully removed.",
      );
    }
    throw failedWrite.reason;
  }

  return requests.length;
}

async function writeSaveComponents(changes, operation) {
  const componentResults = {};
  for (const [component, data] of Object.entries(changes)) {
    if (operation.completedComponents.has(component)) {
      componentResults[component] = operation.completedComponents.get(component);
      continue;
    }

    const rowsSaved = data.requests.length
      ? await appendEmployeeRequestsToOutputTable(data.requests)
      : 0;
    if (rowsSaved > 0) {
      operation.completedComponents.set(component, rowsSaved);
    }
    componentResults[component] = rowsSaved;
    pendingReviewRequests = pendingReviewRequests.concat(data.requests);
    if (rowsSaved > 0) {
      console.info("[LF bridge] save component written to the form", {
        component,
        rowsSaved,
      });
    } else {
      console.info("[LF bridge] save component has no rows to write", { component });
    }
  }
  return componentResults;
}

async function removeTemporaryWorkerRows(employeeNumbers) {
  const requestedNumbers = [...new Set(
    employeeNumbers.map((value) => String(value).trim()),
  )];
  if (requestedNumbers.some(
    (value) => !value || !Number.isFinite(Number(value)) || Number(value) >= 0,
  )) {
    throw new Error("Temporary worker removals require negative employee numbers.");
  }

  const outputNumbers = LFForm.getFieldValues({
    fieldId: FIELD_IDS.request.output.employeeNumber,
  });
  const outputRows = Array.isArray(outputNumbers)
    ? outputNumbers
    : outputNumbers == null || outputNumbers === ""
      ? []
      : [outputNumbers];
  const requestedSet = new Set(requestedNumbers);
  const matchingIndices = outputRows
    .map((value, index) => ({ value: String(value ?? "").trim(), index }))
    .filter((entry) => requestedSet.has(entry.value));
  const foundNumbers = new Set(matchingIndices.map((entry) => entry.value));
  const missingNumbers = requestedNumbers.filter((value) => !foundNumbers.has(value));
  if (missingNumbers.length) {
    throw new Error(`Could not find saved worker row(s): ${missingNumbers.join(", ")}.`);
  }

  const indicesToDelete = matchingIndices
    .map((entry) => entry.index)
    .sort((left, right) => right - left);
  for (const index of indicesToDelete) {
    await LFForm.deleteRow(
      { fieldId: FIELD_IDS.request.outputTable },
      index,
    );
  }

  pendingReviewRequests = pendingReviewRequests.filter(
    (request) => !requestedSet.has(String(request.Employee_Number ?? "").trim()),
  );
  return requestedNumbers.length;
}

window.addEventListener("message", (event) => {
  if (event.data?.type !== "employee-tabulator:ready") return;

  if (event.origin !== TABULATOR_ORIGIN || !event.source) {
    console.warn("[LF bridge] ignored ready message", {
      origin: event.origin,
      expectedOrigin: TABULATOR_ORIGIN,
      hasSource: Boolean(event.source),
    });
    return;
  }

  tabulatorWindow = event.source;
  console.info("[LF bridge] connected");
  sendDataToTabulator();

  if (helloTimer !== null) {
    clearInterval(helloTimer);
    helloTimer = null;
  }
});

window.addEventListener("message", async (event) => {
  const isSaveRequest = event.data?.type === "employee-request:save" &&
    (Array.isArray(event.data.requests) ||
      (event.data.changes && typeof event.data.changes === "object"));
  const isWorkerRemoval = event.data?.type ===
    "employee-request:remove-temporary-workers" &&
    Array.isArray(event.data.employeeNumbers);
  if (
    event.origin !== TABULATOR_ORIGIN ||
    !event.source ||
    event.source !== tabulatorWindow ||
    (!isSaveRequest && !isWorkerRemoval)
  ) {
    return;
  }

  if (saveInProgress) {
    event.source.postMessage(
      {
        type: "employee-request:save-error",
        operationId: event.data.operationId,
        message: "An employee request save is already in progress.",
      },
      TABULATOR_ORIGIN,
    );
    return;
  }

  saveInProgress = true;
  submissionBlocked = true;
  let saveOperationId = null;
  let saveOperation = null;

  try {
    let normalizedSave = null;
    if (!isWorkerRemoval) {
      normalizedSave = normalizeSaveComponents(event.data);
      saveOperationId = typeof event.data.operationId === "string" &&
          event.data.operationId.trim()
        ? event.data.operationId.trim()
        : `legacy-${Date.now()}-${++legacySaveSequence}`;
      saveOperation = getSaveOperation(
        saveOperationId,
        normalizedSave.changes,
      );
      console.info("[LF bridge] save bundle received", {
        operationId: saveOperationId,
        components: Object.keys(normalizedSave.changes),
      });
      if (saveOperation.result) {
        submissionBlocked = false;
        event.source.postMessage(saveOperation.result, TABULATOR_ORIGIN);
        return;
      }
    }

    await writeSaveSummary(
      isWorkerRemoval
        ? "<p>Removing saved worker request. Please wait...</p>"
        : "<p>Saving employee request changes. Please wait...</p>",
    );
    await setSubmissionStatus(false);
    if (isWorkerRemoval) {
      const removedCount = await removeTemporaryWorkerRows(
        event.data.employeeNumbers,
      );
      await writeSaveSummary(buildSaveSummary(pendingReviewRequests));
      await setSubmissionStatus(true);
      submissionBlocked = false;
      event.source.postMessage(
        { type: "employee-request:workers-removed", removedCount },
        TABULATOR_ORIGIN,
      );
      return;
    }

    const componentResults = await writeSaveComponents(
      normalizedSave.changes,
      saveOperation,
    );
    const rowsSaved = Object.values(componentResults)
      .reduce((total, componentRows) => total + componentRows, 0);
    await writeSaveSummary(buildSaveSummary(pendingReviewRequests));
    await setSubmissionStatus(true);
    submissionBlocked = false;
    saveOperation.result = {
      type: "employee-request:saved",
      operationId: saveOperationId,
      rowsSaved,
      components: componentResults,
    };
    event.source.postMessage(saveOperation.result, TABULATOR_ORIGIN);
  } catch (error) {
    console.error("[LF bridge] could not save employee requests", error);
    try {
      await writeSaveSummary(
        `<h3>Save incomplete</h3><p>The latest changes could not be saved completely. Do not submit the form until the save succeeds.</p>${pendingReviewRequests.length ? buildSaveSummary(pendingReviewRequests) : ""}`,
      );
    } catch (summaryError) {
      console.error("[LF bridge] could not update save summary", summaryError);
    }
    event.source.postMessage(
      {
        type: "employee-request:save-error",
        operationId: saveOperationId,
        completedComponents: saveOperation
          ? Object.fromEntries(saveOperation.completedComponents)
          : {},
        message: error instanceof Error ? error.message : String(error),
      },
      TABULATOR_ORIGIN,
    );
  } finally {
    saveInProgress = false;
  }
});

const helloStartedAt = Date.now();

function sendHelloToTabulatorFrames() {
  if (!helloScanLogged) {
    helloScanLogged = true;
    console.info("[LF bridge] sending hello to child frames", {
      frameCount: window.parent.frames.length,
    });
    if (window.parent.frames.length === 0) {
      console.warn("[LF bridge] no child frames found for handshake");
    }
  }

  for (let index = 0; index < window.parent.frames.length; index++) {
    try {
      window.parent.frames[index].postMessage(
        { type: "employee-tabulator:hello" },
        TABULATOR_ORIGIN,
      );
    } catch (error) {
      console.debug("Could not send tabulator hello to frame", index, error);
    }
  }
}

sendHelloToTabulatorFrames();
helloTimer = setInterval(() => {
  if (Date.now() - helloStartedAt >= 60000) {
    clearInterval(helloTimer);
    helloTimer = null;
    console.warn(
      `[LF bridge] no response from ${TABULATOR_ORIGIN} after 60 seconds; check the embedded iframe URL`,
    );
    return;
  }
  sendHelloToTabulatorFrames();
}, 1000);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("employeeTable");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.employeeTableReady },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("employeePii");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.employeePiiReady },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("employeeWorkprograms");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.employeeWorkprogramsReady },
);

LFForm.onFieldChange(
  debounce(() => {
    markDataComponentReceived("accommodations");
    sendDataToTabulator();
  }),
  { fieldId: FIELD_IDS.accommodations },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("flightTable");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.flight.number },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("worksites");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.request.farmTable },
);

LFForm.onFieldChange(
  () => {
    roleReady = true;
    markDataComponentReceived("role");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.request.role },
);
