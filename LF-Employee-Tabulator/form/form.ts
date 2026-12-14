type BridgeRow = Record<string, unknown>;
type TableColumn = { title: string; field: string; fieldId: number | null };
type TableColumnMetadata = {
  label: string;
  attributeName: string;
  componentType: string;
  fieldId: number | null;
};
type TableData = {
  columns: TableColumn[];
  columnMetadata: TableColumnMetadata[];
  rows: BridgeRow[];
};
type TableComponent = {
  settings: Record<string, unknown>;
  data: unknown;
  fieldId?: unknown;
  componentType?: unknown;
};
type TableReport = Record<string, { rowCount: number; columns: TableColumnMetadata[] }>;
type SaveChanges = Record<string, { requests: BridgeRow[] }>;
type SaveResult = {
  type: "employee-request:saved";
  operationId: string | null;
  rowsSaved: number;
  components: Record<string, number>;
  discardedComponents: string[];
};
type SaveOperation = {
  fingerprint: string;
  completedComponents: Map<string, number>;
  result: SaveResult | null;
};
type SubmissionCheck = { allowed: true } | { allowed: false; message: string };
type ComponentName = keyof typeof DATA_COMPONENTS;

const FIELD_IDS = Object.freeze({
  employeeTable: { table: 93, ready: 97 },
  doNotHireList: { table: 186, ready: 187, employeeNumber: 187 },
  employeePii: { table: 123, ready: 128 },
  employeeWorkprograms: { table: 124, ready: 129 },
  sectionsActioned: 150,
  flight: {
    table: 99,
    ready: 101,
  },
  worksites: {
    table: 111,
    ready: 112,
  },
  pendingWorkerRequests: {
    table: 160,
    ready: 170,
  },
  request: { role: 110, userName: 171 },
  output: {
    table: 71,
    columns: {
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
      rate: 182,
      role: 188,
    },
  },
  approvalsOutput: {
    table: 183,
    columns: {
      employeeNumber: 184,
      status: 185,
    },
  },
  additionalWorkerOutput: {
    table: 151,
    columns: {
      worksite: 152,
      role: 153,
      workProgram: 159,
      rate: 154,
      firstName: 155,
      lastName: 163,
      status: 174,
      referrer: 156,
      phoneNumber: 157,
      email: 158,
      tempEmployeeNumber: 176,
      gender: 179,
    },
  },
});

const INIT_SCHEMA_VERSION = 3;
const SAVE_SCHEMA_VERSION = 3;
const SUPPORTED_SAVE_SCHEMA_VERSIONS = [2, SAVE_SCHEMA_VERSION];
const INITIAL_DATA_SEND_DEBOUNCE_MS = 1000;
const INITIAL_DATA_SEND_MAX_WAIT_MS = 20000;
const SECTION_ACTIONED_OPTIONS = [
  "Rehire",
  "ManagerHireRequest",
  "Flight",
  "Approval",
];
const DATA_COMPONENTS = Object.freeze({
  employeeTable: {
    table: FIELD_IDS.employeeTable.table,
    ready: FIELD_IDS.employeeTable.ready,
  },
  doNotHireList: {
    table: FIELD_IDS.doNotHireList.table,
    ready: FIELD_IDS.doNotHireList.ready,
  },
  employeePii: {
    table: FIELD_IDS.employeePii.table,
    ready: FIELD_IDS.employeePii.ready,
  },
  employeeWorkprograms: {
    table: FIELD_IDS.employeeWorkprograms.table,
    ready: FIELD_IDS.employeeWorkprograms.ready,
  },
  flightTable: {
    table: FIELD_IDS.flight.table,
    ready: FIELD_IDS.flight.ready,
  },
  worksites: {
    table: FIELD_IDS.worksites.table,
    ready: FIELD_IDS.worksites.ready,
  },
  pendingWorkerRequests: {
    table: FIELD_IDS.pendingWorkerRequests.table,
    ready: FIELD_IDS.pendingWorkerRequests.ready,
  },
  role: { field: FIELD_IDS.request.role, ready: FIELD_IDS.request.role },
});
const TAB_DEFINITIONS = Object.freeze({
  employeeRequests: {
    roles: ["HR", "Manager", "SeniorManager"],
    saveEnabled: true,
  },
  additionalWorkers: {
    roles: ["HR", "Manager", "SeniorManager"],
    saveEnabled: true,
  },
  approvals: { roles: ["SeniorManager"], saveEnabled: true },
  flightEntry: { roles: ["HR"], saveEnabled: false },
});

function isBlankTableValue(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "bigint"
  ) {
    return false;
  }
  if (value instanceof Date) return Number.isNaN(value.getTime());
  if (Array.isArray(value)) return value.every(isBlankTableValue);
  if (typeof value === "object") {
    return Object.values(value).every(isBlankTableValue);
  }
  return String(value).trim() === "";
}

function toTabulatorData(input: unknown, tableName: string, filterBlankRows = false): TableData {
  const records = Array.isArray(input)
    ? input
    : input == null || input === ""
      ? []
      : [input];

  const componentsByRow = records.map((record) =>
    Object.values(record ?? {}).filter(
      (item): item is TableComponent =>
        !!item &&
        typeof item === "object" &&
        !!(item as TableComponent).settings &&
        Object.hasOwn(item, "data"),
    ),
  );

  const columnMap = new Map<string, TableColumn>();
  const discoveredColumns = new Map<string, TableColumnMetadata>();
  for (const components of componentsByRow) {
    for (const component of components) {
      const { label, attributeName, componentType } = component.settings;
      const fieldId = component.fieldId ?? component.settings.fieldId;
      const numericFieldId = Number(fieldId);
      const columnLabel = String(label ?? "");
      const field =
        columnLabel ||
        String(attributeName ?? "") ||
        `Unlabeled_${fieldId ?? "column"}`;
      const type = String(
        componentType || component.componentType || "Unknown",
      );
      const descriptor = {
        label: columnLabel,
        attributeName: String(attributeName ?? ""),
        componentType: type,
        fieldId:
          fieldId != null && Number.isInteger(numericFieldId)
            ? numericFieldId
            : null,
      };
      const descriptorKey = JSON.stringify(descriptor);
      if (!discoveredColumns.has(descriptorKey)) {
        discoveredColumns.set(descriptorKey, descriptor);
      }

      if (!columnMap.has(field)) {
        columnMap.set(field, {
          title: columnLabel || field,
          field,
          fieldId: descriptor.fieldId,
        });
      }
    }
  }

  const columns = [...columnMap.values()];
  const allRows = componentsByRow.map((components) => {
    const row: BridgeRow = Object.fromEntries(columns.map(({ field }) => [field, ""]));

    for (const component of components) {
      const { label, attributeName, fieldId } = component.settings;
      const componentFieldId = component.fieldId ?? fieldId;
      const field =
        String(label ?? "") ||
        String(attributeName ?? "") ||
        `Unlabeled_${componentFieldId ?? "column"}`;
      row[field] = component.data ?? "";
    }

    return row;
  });
  const rows = filterBlankRows
    ? allRows.filter((row) =>
        Object.values(row).some((value) => !isBlankTableValue(value)),
      )
    : allRows;

  const columnMetadata = [...discoveredColumns.values()];
  if (activeTableColumnReport) {
    activeTableColumnReport[tableName] = {
      rowCount: rows.length,
      columns: columnMetadata,
    };
  }
  console.info("[LF bridge] table read complete", {
    table: tableName,
    rowCount: rows.length,
    rawRowCount: allRows.length,
    columnCount: columnMetadata.length,
    columns: columnMetadata.map(({ label }) => label),
  });

  return { columns, columnMetadata, rows };
}

const TABULATOR_ORIGIN = "https://jealous-fruits.github.io";
const SUBMIT_STATUS_FIELD = Object.freeze({ variableName: "Submit_Status" });
const SAVE_SUMMARY_FIELD = Object.freeze({ fieldId: 122 });
let tabulatorWindow: Window | null = null;
let helloTimer: ReturnType<typeof setInterval> | null = null;
let initialDataSent = false;
let initialDataSendDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let initialDataSendMaxWaitTimer: ReturnType<typeof setTimeout> | null = null;
let helloScanLogged = false;
let saveInProgress = false;
let submissionBlocked = false;
let pendingReviewRequests: BridgeRow[] = [];
let activeTableColumnReport: TableReport | null = null;
let legacySaveSequence = 0;
const additionalWorkerOutputRowIndices = new Map<string, number>();
const receivedDataComponents = new Set<ComponentName>();
const completedSaveOperations = new Map<string, SaveOperation>();

function isSubmitStatusTrue() {
  const fieldValue: unknown = LFForm.getFieldValues(SUBMIT_STATUS_FIELD);
  const value = Array.isArray(fieldValue) ? fieldValue[0] : fieldValue;
  if (value && typeof value === "object") {
    return (
      String((value as BridgeRow).data ?? (value as BridgeRow).value ?? (value as BridgeRow).label ?? "")
        .trim()
        .toLowerCase() === "true"
    );
  }
  return (
    value === true ||
    String(value ?? "")
      .trim()
      .toLowerCase() === "true"
  );
}

async function setSubmissionStatus(allowed: boolean) {
  const expectedValue = allowed ? "True" : "False";
  await LFForm.setFieldValues(SUBMIT_STATUS_FIELD, expectedValue);
  if (isSubmitStatusTrue() !== allowed) {
    throw new Error(`Submit_Status did not update to ${expectedValue}.`);
  }
}

function verifyTabulatorSubmissionState(): Promise<SubmissionCheck> {
  const targetWindow = tabulatorWindow;
  if (!targetWindow) return Promise.resolve({ allowed: true });

  return new Promise<SubmissionCheck>((resolve) => {
    const finish = (result: SubmissionCheck) => {
      window.removeEventListener("message", handleMessage);
      clearTimeout(timeoutId);
      resolve(result);
    };
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== TABULATOR_ORIGIN || event.source !== targetWindow) {
        return;
      }
      if (event.data?.type === "employee-tabulator:submission-ready") {
        finish({ allowed: true });
      } else if (event.data?.type === "employee-tabulator:submission-blocked") {
        finish({
          allowed: false,
          message: String(
            event.data.message ||
              "Save pending employee request changes before submitting.",
          ),
        });
      }
    };

    window.addEventListener("message", handleMessage);
    const timeoutId = window.setTimeout(() => {
      console.error(
        "[LF bridge] timed out checking employee request changes before submission",
      );
      finish({
        allowed: false,
        message:
          "Could not verify pending changes. Wait for the employee page to respond, then submit again.",
      });
    }, 2000);

    try {
      targetWindow.postMessage(
        { type: "employee-tabulator:submission-check" },
        TABULATOR_ORIGIN,
      );
    } catch (error) {
      console.error(
        "[LF bridge] could not check employee request changes before submission",
        error,
      );
      finish({
        allowed: false,
        message:
          "Could not verify pending changes. Reload the employee page, then submit again.",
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
      error:
        "Employee request data has not finished saving. Wait for the save to complete before submitting.",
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

function readFlightRows() {
  const rawValues = LFForm.getFieldValues({ fieldId: FIELD_IDS.flight.table });
  return toTabulatorData(rawValues, "flights", true).rows;
}

function readEmployeeRows() {
  const employeeTable = LFForm.getFieldValues({
    fieldId: FIELD_IDS.employeeTable.table,
  });
  return toTabulatorData(employeeTable, "employees", true).rows;
}

function readDoNotHireEmployeeNumbers() {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.doNotHireList.table,
  });
  const table = toTabulatorData(rawValues, "doNotHireList", true);
  return readTableColumnValues(
    table,
    FIELD_IDS.doNotHireList.employeeNumber,
    "Do Not Hire list",
  )
    .map(tableFieldText)
    .filter(Boolean);
}

function tableFieldText(value: unknown): string {
  if (value && typeof value === "object") {
    const field = value as BridgeRow;
    return String(field.data ?? field.value ?? field.label ?? "").trim();
  }
  return String(value ?? "").trim();
}

function readEmployeePiiRows() {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.employeePii.table,
  });
  return toTabulatorData(rawValues, "employeePii", true).rows;
}

function readEmployeeWorkprogramRows() {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.employeeWorkprograms.table,
  });
  return toTabulatorData(rawValues, "employeeWorkprograms", true).rows;
}

function readTableColumnValues(
  tableData: TableData,
  fieldId: number,
  tableName: string,
  allowMissing = false,
) {
  const column = tableData.columns.find(
    (candidate) => candidate.fieldId === fieldId,
  );
  if (!column) {
    if (allowMissing) {
      console.warn("[LF bridge] table is missing an internal field", {
        table: tableName,
        fieldId,
      });
      return tableData.rows.map(() => "");
    }
    throw new Error(
      `The ${tableName} does not contain the configured field ID ${fieldId}.`,
    );
  }
  return tableData.rows.map((row) => row[column.field] ?? "");
}

function readOutputEmployeeNumbers() {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.output.table,
  });
  const table = toTabulatorData(rawValues, "requestOutput");
  return readTableColumnValues(
    table,
    FIELD_IDS.output.columns.employeeNumber,
    "employee request output table",
  ).map(tableFieldText);
}

function readAdditionalWorkerOutputTable() {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.additionalWorkerOutput.table,
  });
  return toTabulatorData(rawValues, "additionalWorkerOutput");
}

function readApprovalOutputTable() {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.approvalsOutput.table,
  });
  return toTabulatorData(rawValues, "approvalsOutput");
}

function readApprovalDecisions() {
  const table = readApprovalOutputTable();
  const employeeNumbers = readTableColumnValues(
    table,
    FIELD_IDS.approvalsOutput.columns.employeeNumber,
    "approval output table",
  ).map(tableFieldText);
  const statuses = readTableColumnValues(
    table,
    FIELD_IDS.approvalsOutput.columns.status,
    "approval output table",
  ).map(tableFieldText);
  const decisions: Record<string, string> = {};
  for (let index = 0; index < employeeNumbers.length; index++) {
    const employeeNumber = employeeNumbers[index];
    const status = statuses[index];
    if (!employeeNumber && !status) continue;
    if (
      !employeeNumber ||
      !["Approved", "Management Refusal"].includes(status)
    ) {
      throw new Error(
        `Approval output row ${index + 1} must have an employee number and a valid decision status.`,
      );
    }
    decisions[employeeNumber] = status;
  }
  return decisions;
}

function readPendingWorkerRequestRows(): BridgeRow[] {
  const rawValues = LFForm.getFieldValues({
    fieldId: FIELD_IDS.pendingWorkerRequests.table,
  });
  return toTabulatorData(rawValues, "pendingWorkerRequests", true).rows.map(
    (request) => {
      const firstName = String(request.FirstName ?? "").trim();
      const lastName = String(request.LastName ?? "").trim();
      return {
        ...request,
        FullName: firstName || lastName ? `${lastName}, ${firstName}` : "",
      };
    },
  );
}

function readUserRole() {
  if (!FIELD_IDS.request.role) return "";
  const roleValue: unknown = LFForm.getFieldValues({
    fieldId: FIELD_IDS.request.role,
  });
  const value = Array.isArray(roleValue) ? roleValue[0] : roleValue;
  if (value && typeof value === "object") {
    return tableFieldText(value);
  }
  return String(value ?? "").trim();
}

function readUserName() {
  const rawValue: unknown = LFForm.getFieldValues({
    fieldId: FIELD_IDS.request.userName,
  });
  const value = Array.isArray(rawValue) ? rawValue[0] : rawValue;
  if (value && typeof value === "object") {
    return tableFieldText(value);
  }
  return String(value ?? "").trim();
}

function readSectionActionedChoices() {
  const rawValue: unknown = LFForm.getFieldValues({
    fieldId: FIELD_IDS.sectionsActioned,
  });
  const value =
    rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)
      ? ((rawValue as BridgeRow).value ?? (rawValue as BridgeRow).data ?? [])
      : rawValue;
  const values = Array.isArray(value) ? value : value == null ? [] : [value];
  return new Set(
    values
      .map(tableFieldText)
      .filter((choice) => SECTION_ACTIONED_OPTIONS.includes(choice)),
  );
}

async function updateSectionsActioned(updates: Record<string, boolean>) {
  const validUpdates = Object.entries(updates).filter(
    ([section, checked]) =>
      SECTION_ACTIONED_OPTIONS.includes(section) &&
      typeof checked === "boolean",
  );
  if (validUpdates.length === 0) return;

  const checkedSections = readSectionActionedChoices();
  for (const [section, checked] of validUpdates) {
    if (checked) checkedSections.add(section);
    else checkedSections.delete(section);
  }
  const value = SECTION_ACTIONED_OPTIONS.filter((section) =>
    checkedSections.has(section),
  );
  const otherChoiceValue = SECTION_ACTIONED_OPTIONS.filter(
    (section) => !checkedSections.has(section),
  );
  // This form passes unchecked choices as an array, unlike the reference type.
  const sectionForm = LFForm as typeof LFForm & {
    setFieldValues(
      field: { fieldId: number },
      choices: { value: string[]; otherChoiceValue: string[] },
    ): ReturnType<typeof LFForm.setFieldValues>;
  };
  await sectionForm.setFieldValues(
    { fieldId: FIELD_IDS.sectionsActioned },
    { value, otherChoiceValue },
  );
  console.info("[LF bridge] updated actioned sections", {
    checked: value,
    unchecked: otherChoiceValue,
  });
}

function buildSharedData() {
  const worksites = toTabulatorData(
    LFForm.getFieldValues({ fieldId: FIELD_IDS.worksites.table }),
    "worksites",
    true,
  ).rows;
  return { worksites };
}

function buildEmployeeRequestsTabData(role: string, pendingWorkerRequests: BridgeRow[]) {
  return {
    employees: readEmployeeRows(),
    doNotHireEmployeeNumbers: readDoNotHireEmployeeNumbers(),
    employeePii: role === "HR" ? readEmployeePiiRows() : [],
    employeeWorkprograms: readEmployeeWorkprogramRows(),
    flights: readFlightRows(),
    pendingWorkerRequests,
  };
}

function buildAdditionalWorkersTabData(currentRequests: BridgeRow[]) {
  return { currentRequests };
}

function buildFlightEntryTabData() {
  return {};
}

function buildTabsData(role: string) {
  const pendingWorkerRequests = readPendingWorkerRequestRows();
  const tabs: {
    employeeRequests: ReturnType<typeof buildEmployeeRequestsTabData>;
    additionalWorkers: ReturnType<typeof buildAdditionalWorkersTabData>;
    approvals?: { decisions: Record<string, string> };
    flightEntry?: Record<string, never>;
  } = {
    employeeRequests: buildEmployeeRequestsTabData(role, pendingWorkerRequests),
    additionalWorkers: buildAdditionalWorkersTabData(pendingWorkerRequests),
  };
  if (role === "SeniorManager") {
    tabs.approvals = { decisions: readApprovalDecisions() };
  }
  if (role === "HR") {
    tabs.flightEntry = buildFlightEntryTabData();
  }
  return tabs;
}

function buildInitialDataPackage(role: string) {
  const previousTableColumnReport = activeTableColumnReport;
  const tableColumns: TableReport = {};
  activeTableColumnReport = tableColumns;
  try {
    const shared = buildSharedData();
    const tabs = buildTabsData(role);
    const employeeRequests = tabs.employeeRequests;
    const userName = readUserName();
    return {
      type: "employee-tabulator:init",
      schemaVersion: INIT_SCHEMA_VERSION,
      data: {
        role,
        userName,
        shared,
        tabs,
        tableColumns,
        // Keep these aliases while the iframe and form script are deployed separately.
        Role: role,
        employees: employeeRequests.employees,
        worksites: shared.worksites,
        flights: employeeRequests.flights,
      },
    };
  } finally {
    activeTableColumnReport = previousTableColumnReport;
  }
}

function requiredDataComponents(role: string) {
  return (Object.keys(DATA_COMPONENTS) as ComponentName[])
    .filter((name) => name !== "employeePii" || role === "HR")
    .map((name) => ({ name, ...DATA_COMPONENTS[name] }));
}

const DATA_COMPONENT_LABELS = Object.freeze({
  employeeTable: "Employees",
  doNotHireList: "Do Not Hire List",
  employeePii: "Employee personal details",
  employeeWorkprograms: "Employee work programs",
  flightTable: "Flights and request details",
  worksites: "Worksites",
  pendingWorkerRequests: "Pending worker requests",
  role: "User role",
});

function pendingDataComponents() {
  const role = readUserRole();
  const componentRole =
    role === "HR" || role === "Manager" || role === "SeniorManager"
      ? role
      : "Manager";
  return requiredDataComponents(componentRole).filter(
    ({ name }) => !receivedDataComponents.has(name),
  );
}

function buildDataProgress() {
  const role = readUserRole();
  const componentRole =
    role === "HR" || role === "Manager" || role === "SeniorManager"
      ? role
      : "Manager";
  const components = requiredDataComponents(componentRole).map(
    ({ name }) => ({
      name,
      label: DATA_COMPONENT_LABELS[name] || name,
      loaded: receivedDataComponents.has(name),
      required: true,
    }),
  );
  return { role: role || null, components };
}

function sendDataProgress() {
  if (!tabulatorWindow || initialDataSent) return;
  tabulatorWindow.postMessage(
    {
      type: "employee-tabulator:loading-progress",
      progress: buildDataProgress(),
    },
    TABULATOR_ORIGIN,
  );
}

function markDataComponentReceived(name: ComponentName) {
  if (receivedDataComponents.has(name)) return;
  receivedDataComponents.add(name);
  console.info("[LF bridge] received data component", {
    component: name,
    ...DATA_COMPONENTS[name],
  });
  sendDataProgress();
}

function sendInitialDataPackage(force = false) {
  if (!tabulatorWindow || initialDataSent) return;
  const role = readUserRole();
  if (role) markDataComponentReceived("role");

  const missingComponents = requiredDataComponents(role)
    .filter(({ name }) => !receivedDataComponents.has(name))
    .map(({ name }) => name);
  if (missingComponents.length > 0 && !force) return;

  if (initialDataSendDebounceTimer !== null) {
    clearTimeout(initialDataSendDebounceTimer);
    initialDataSendDebounceTimer = null;
  }
  if (initialDataSendMaxWaitTimer !== null) {
    clearTimeout(initialDataSendMaxWaitTimer);
    initialDataSendMaxWaitTimer = null;
  }

  if (missingComponents.length > 0) {
    console.warn(
      "[LF bridge] sending initial data package with missing components",
      {
        missingComponents,
      },
    );
  }

  const payload = buildInitialDataPackage(role);
  tabulatorWindow.postMessage(payload, TABULATOR_ORIGIN);
  initialDataSent = true;
  clearInterval(readinessLogTimer);
  console.info("[LF bridge] initial data package sent", {
    components: Object.keys(payload.data.tabs),
    employeeCount: payload.data.employees.length,
    worksiteCount: payload.data.worksites.length,
    flightCount: payload.data.flights.length,
  });
}

function sendDataToTabulator() {
  if (!tabulatorWindow || initialDataSent) return;
  const role = readUserRole();
  if (role) markDataComponentReceived("role");

  if (initialDataSendMaxWaitTimer === null) {
    initialDataSendMaxWaitTimer = setTimeout(
      () => sendInitialDataPackage(true),
      INITIAL_DATA_SEND_MAX_WAIT_MS,
    );
  }

  const missingComponents = requiredDataComponents(role).some(
    ({ name }) => !receivedDataComponents.has(name),
  );
  if (missingComponents) return;

  if (initialDataSendDebounceTimer !== null) {
    clearTimeout(initialDataSendDebounceTimer);
  }
  initialDataSendDebounceTimer = setTimeout(
    () => sendInitialDataPackage(),
    INITIAL_DATA_SEND_DEBOUNCE_MS,
  );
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

const readinessLogTimer = setInterval(() => {
  if (initialDataSent) {
    clearInterval(readinessLogTimer);
    return;
  }

  const components = pendingDataComponents();
  if (components.length > 0) {
    console.info("[LF bridge] still waiting for data components", {
      role: readUserRole() || "pending",
      components,
    });
  }
}, 10000);

function requestTextOrDefault(value: unknown, fallback: string): string {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function normalizeAdditionalWorkerRequest(request: BridgeRow, index: number, schemaVersion: number) {
  const isLegacy = schemaVersion === 2;
  const worker = {
    Employee_Number: String(request.Employee_Number ?? "").trim(),
    Worksite: String(
      request.Worksite ?? (isLegacy ? request.Farm : "") ?? "",
    ).trim(),
    Role: String(
      request.Role ?? (isLegacy ? request.Position : "") ?? "",
    ).trim(),
    WorkProgram: String(
      request.WorkProgram ?? (isLegacy ? request.Workprogram : "") ?? "",
    ).trim(),
    Rate: String(request.Rate ?? "").trim(),
    FirstName: String(request.FirstName ?? "").trim(),
    LastName: String(request.LastName ?? "").trim(),
    Status: requestTextOrDefault(request.Status, "Pending"),
    Referrer: String(request.Referrer ?? "").trim(),
    PhoneNumber: String(request.PhoneNumber ?? "").trim(),
    Email: String(request.Email ?? "").trim(),
    Gender: String(request.Gender ?? "").trim(),
  };
  const requestLabel = `Additional worker request ${index + 1}`;
  if (
    !worker.Employee_Number ||
    !Number.isFinite(Number(worker.Employee_Number)) ||
    Number(worker.Employee_Number) >= 0
  ) {
    throw new Error(
      `${requestLabel} is missing its temporary worker identifier.`,
    );
  }

  const legacyName = String(
    request.Name ?? (isLegacy ? request.FullName : "") ?? "",
  ).trim();
  if (legacyName && !worker.FirstName && !worker.LastName) {
    throw new Error(
      `${requestLabel} must use separate FirstName and LastName fields.`,
    );
  }

  const missingFields = (["Worksite", "Role", "WorkProgram"] as const).filter(
    (field) => !worker[field],
  );
  if (missingFields.length) {
    throw new Error(
      `${requestLabel} is missing required field(s): ${missingFields.join(", ")}.`,
    );
  }
  if (worker.Gender && !["M", "F"].includes(worker.Gender)) {
    throw new Error(`${requestLabel} Gender must be "M" or "F".`);
  }
  const hasFirstName = Boolean(worker.FirstName);
  const hasLastName = Boolean(worker.LastName);
  if (hasFirstName !== hasLastName) {
    throw new Error(
      `${requestLabel} must include both FirstName and LastName, or neither.`,
    );
  }
  if (hasFirstName && !worker.Referrer) {
    throw new Error(`${requestLabel} with a name must include a Referrer.`);
  }
  if (hasFirstName && !worker.PhoneNumber && !worker.Email) {
    throw new Error(
      `${requestLabel} with a Name must include a phone number or email.`,
    );
  }
  return worker;
}

function normalizeSaveRequest(
  component: string,
  request: BridgeRow,
  index: number,
  schemaVersion: number,
  pendingWorkerRequestsByEmployee: Map<string, BridgeRow> | undefined,
  returningEmployeeRatesByEmployee: Map<string, unknown> | undefined,
  role: string,
): BridgeRow {
  if (component === "approvals") {
    const employeeNumber = String(request.Employee_Number ?? "").trim();
    const status = String(request.Status ?? "").trim();
    if (!employeeNumber) {
      throw new Error(
        `Approval decision ${index + 1} requires an employee number.`,
      );
    }
    if (!["Approved", "Management Refusal"].includes(status)) {
      throw new Error(
        `Approval decision ${index + 1} must be "Approved" or "Management Refusal".`,
      );
    }
    return { Employee_Number: employeeNumber, Status: status };
  }
  if (component === "additionalWorkers") {
    return {
      ...normalizeAdditionalWorkerRequest(request, index, schemaVersion),
      Status: role === "SeniorManager" ? "Approved" : "Pending",
    };
  }
  if (component === "employeeRequests" && Number(request.Employee_Number) < 0) {
    const sourceRequest = pendingWorkerRequestsByEmployee!.get(
      String(request.Employee_Number ?? "").trim(),
    );
    const requestWithSource = { ...request };
    if (sourceRequest) {
      for (const field of [
        "Worksite",
        "Role",
        "WorkProgram",
        "Rate",
        "FirstName",
        "LastName",
        "Referrer",
        "PhoneNumber",
        "Email",
        "Gender",
      ]) {
        if (!String(requestWithSource[field] ?? "").trim()) {
          requestWithSource[field] = sourceRequest[field] ?? "";
        }
      }
    }
    const worker = normalizeAdditionalWorkerRequest(
      requestWithSource,
      index,
      schemaVersion,
    );
    if (role === "SeniorManager" && worker.Status === "Pending") {
      worker.Status = "Approved";
    }
    return worker;
  }
  if (
    component === "employeeRequests" &&
    (role === "Manager" || role === "SeniorManager") &&
    Number(request.Employee_Number) >= 0 &&
    ["Requested", ...(role === "SeniorManager" ? ["Approved"] : [])].includes(
      String(request.Request_Status ?? "").trim(),
    )
  ) {
    const missingFields = ["Role"].filter(
      (field) => !String(request[field] ?? "").trim(),
    );
    if (missingFields.length) {
      throw new Error(
        `Returning-employee request ${String(request.Employee_Number)} requires ${missingFields.join(" and ")}.`,
      );
    }
  }
  if (
    component === "employeeRequests" &&
    Number(request.Employee_Number) >= 0 &&
    !String(request.Rate ?? "").trim() &&
    ["Approved", "Management Refusal"].includes(
      String(request.Request_Status ?? ""),
    )
  ) {
    return {
      ...request,
      Rate:
        returningEmployeeRatesByEmployee!.get(
          String(request.Employee_Number ?? "").trim(),
        ) ?? "",
    };
  }
  return {
    ...request,
    ...(role === "SeniorManager" &&
        String(request.Request_Status ?? "").trim() === "Requested"
      ? { Request_Status: "Approved" }
      : {}),
  };
}

function requestDateTime(value: unknown) {
  const source = value && typeof value === "object" ? value as BridgeRow : null;
  const rawDate = source ? source.dateStr : value;
  const dateStr = String(rawDate ?? "")
    .split("T")[0]
    .trim();
  return {
    dateStr: dateStr || "1900-01-01",
    ...(dateStr && source?.timeStr ? { timeStr: String(source.timeStr) } : {}),
  };
}

function hasEmployeeFlightData(request: BridgeRow) {
  const dateTime = request.Flight_DateTime;
  const hasDateTime =
    dateTime && typeof dateTime === "object"
      ? Boolean((dateTime as BridgeRow).dateStr || (dateTime as BridgeRow).timeStr)
      : Boolean(String(dateTime ?? "").trim());
  return (
    hasDateTime ||
    [
      request.Flight_Number,
      request.Flight_Carrier,
      request.Flight_Origin,
      request.Flight_Destination,
    ].some((value) => Boolean(String(value ?? "").trim()))
  );
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      } as Record<string, string>)[character],
  );
}

function summaryDateTime(value: unknown) {
  const source = value && typeof value === "object" ? value as BridgeRow : null;
  const date = String(source?.dateStr ?? value ?? "").trim();
  const time = String(source?.timeStr ?? "").trim();
  return [date, time].filter(Boolean).join(" ");
}

function buildSaveSummary(requests: BridgeRow[]) {
  const employeeSummaries = [];
  const specificNewHireSummaries = [];
  const approvalSummaries = [];
  const anonymousNewHiresByWorksite = new Map<string, number>();

  for (const rawRequest of requests) {
    const request = rawRequest ?? {};
    const employeeNumber = String(request.Employee_Number ?? "").trim();
    if (request.__approval === true) {
      approvalSummaries.push(
        `<li><strong>Employee #${escapeHtml(employeeNumber || "unknown")}</strong> — ${escapeHtml(request.Status)}</li>`,
      );
      continue;
    }
    const isNewHire = Number(employeeNumber) < 0;
    const name =
      [request.FirstName, request.LastName]
        .map((part) => String(part ?? "").trim())
        .filter(Boolean)
        .join(" ") || String(request.FullName ?? "").trim();
    const phoneNumber = String(request.PhoneNumber ?? "").trim();
    const email = String(request.Email ?? "").trim();
    const worksite = requestTextOrDefault(
      request.Worksite ?? request.Farm,
      "Unspecified worksite",
    );

    if (isNewHire && !name && !phoneNumber && !email) {
      anonymousNewHiresByWorksite.set(
        worksite,
        (anonymousNewHiresByWorksite.get(worksite) ?? 0) + 1,
      );
      continue;
    }

    const details = isNewHire
      ? [`Worksite: ${worksite}`]
      : [
          `Status: ${requestTextOrDefault(request.Request_Status, "Cancel")}`,
          `Worksite: ${worksite}`,
        ];

    if (isNewHire) {
      if (request.Role) details.push(`Role: ${request.Role}`);
      if (request.WorkProgram)
        details.push(`Work Program: ${request.WorkProgram}`);
      if (request.Rate) details.push(`Rate: ${request.Rate}`);
      if (request.Referrer) details.push(`Referrer: ${request.Referrer}`);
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

  const anonymousNewHireCount = [
    ...anonymousNewHiresByWorksite.values(),
  ].reduce((total, count) => total + count, 0);
  const newHireCount = specificNewHireSummaries.length + anonymousNewHireCount;
  const anonymousNewHireSummaries = [
    ...anonymousNewHiresByWorksite.entries(),
  ].map(([worksite, count]) => {
    const hireLabel = count === 1 ? "new hire" : "new hires";
    return `<li>${count} ${hireLabel} requested for ${escapeHtml(worksite)}</li>`;
  });
  const employeeSection = employeeSummaries.length
    ? `<h4>Employee requests</h4><ul>${employeeSummaries.join("")}</ul>`
    : "";
  const approvalSection = approvalSummaries.length
    ? `<h4>Approvals</h4><ul>${approvalSummaries.join("")}</ul>`
    : "";
  const specificNewHireSection = specificNewHireSummaries.length
    ? `<h4>Specific New Worker Requests</h4><ul>${specificNewHireSummaries.join("")}</ul>`
    : "";
  const anonymousNewHireSection = anonymousNewHireSummaries.length
    ? `<h4>Unspecified New Worker Requests</h4><ul>${anonymousNewHireSummaries.join("")}</ul>`
    : "";
  return `<h3>Review pending changes</h3><p>${employeeSummaries.length} employee request(s), ${newHireCount} new hire(s), and ${approvalSummaries.length} approval decision(s) are pending submission. Verify these details before submitting the form.</p>${employeeSection}${approvalSection}${specificNewHireSection}${anonymousNewHireSection}`;
}

async function writeSaveSummary(content: string) {
  await LFForm.changeFieldSettings(SAVE_SUMMARY_FIELD, { content });
}

async function setOutputFieldValue(
  fieldName: string,
  fieldId: number,
  index: number,
  value: unknown,
) {
  try {
    // The form's output fields also accept date-only values not modeled by the
    // reference setter type; preserve the runtime values passed by the bridge.
    await LFForm.setFieldValues(
      { fieldId, index },
      value as Parameters<typeof LFForm.setFieldValues>[1],
    );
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

function normalizeSaveComponents(message: {
  schemaVersion?: number;
  changes?: Record<string, { requests?: unknown }>;
  requests?: unknown;
}) {
  const role = readUserRole();
  if (role !== "HR" && role !== "Manager" && role !== "SeniorManager") {
    throw new Error("Cannot save requests without a recognized user role.");
  }
  const schemaVersion = message.schemaVersion ?? 2;
  if (!SUPPORTED_SAVE_SCHEMA_VERSIONS.includes(schemaVersion)) {
    throw new Error(`Unsupported save schema version: ${schemaVersion}.`);
  }

  if (message.changes && typeof message.changes === "object") {
    const employeeRequests = message.changes.employeeRequests;
    const hasPendingWorkerChanges =
      employeeRequests &&
      Array.isArray(employeeRequests.requests) &&
      employeeRequests.requests.some(
        (request) => Number(request?.Employee_Number) < 0,
      );
    const pendingWorkerRequestsByEmployee = new Map(
      hasPendingWorkerChanges
        ? readPendingWorkerRequestRows().map((request) => [
            String(request.Employee_Number ?? "").trim(),
            request as BridgeRow,
          ])
        : [],
    );
    const hasReturningEmployeeDecisions =
      role === "SeniorManager" &&
      employeeRequests &&
      Array.isArray(employeeRequests.requests) &&
      employeeRequests.requests.some(
        (request) =>
          Number(request?.Employee_Number) >= 0 &&
          ["Approved", "Management Refusal"].includes(
            String(request?.Request_Status ?? ""),
          ),
      );
    const returningEmployeeRatesByEmployee = new Map(
      hasReturningEmployeeDecisions
        ? readFlightRows().map((request) => [
            String(request.Employee_Number ?? "").trim(),
            request.Rate ?? "",
          ])
        : [],
    );
    const allowedComponents = Object.entries(TAB_DEFINITIONS)
      .filter(
        ([, definition]) =>
          definition.saveEnabled && definition.roles.includes(role),
      )
      .map(([name]) => name);
    const unknownComponents = Object.keys(message.changes).filter(
      (name) => !allowedComponents.includes(name),
    );
    if (unknownComponents.length) {
      throw new Error(
        `Save contains unavailable component(s): ${unknownComponents.join(", ")}.`,
      );
    }

    const changes: SaveChanges = {};
    for (const name of Object.keys(message.changes)) {
      const component = message.changes[name];
      if (
        !component ||
        typeof component !== "object" ||
        !Array.isArray(component.requests)
      ) {
        throw new Error(
          `Save component "${name}" must contain a requests array.`,
        );
      }
      changes[name] = {
        requests: component.requests.map((request, index) => {
          if (
            !request ||
            typeof request !== "object" ||
            Array.isArray(request)
          ) {
            throw new Error(
              `Save component "${name}" contains an invalid request.`,
            );
          }
          return normalizeSaveRequest(
            name,
            request as BridgeRow,
            index,
            schemaVersion,
            pendingWorkerRequestsByEmployee,
            returningEmployeeRatesByEmployee,
            role,
          );
        }),
      };
    }

    return { role, changes };
  }

  if (Array.isArray(message.requests)) {
    const changes: SaveChanges = {
      employeeRequests: { requests: [] },
      additionalWorkers: { requests: [] },
    };
    for (const request of message.requests) {
      if (!request || typeof request !== "object" || Array.isArray(request)) {
        throw new Error("Legacy save contains an invalid request.");
      }
      const component =
        Number(request.Employee_Number) < 0
          ? "additionalWorkers"
          : "employeeRequests";
      changes[component].requests.push(
        normalizeSaveRequest(
          component,
          request,
          changes[component].requests.length,
          schemaVersion,
          undefined,
          undefined,
          role,
        ),
      );
    }
    return { role, changes };
  }

  throw new Error(
    "Save message must contain tab-keyed changes or legacy requests.",
  );
}

function getSaveOperation(operationId: string, changes: SaveChanges): SaveOperation {
  const fingerprint = JSON.stringify(changes);
  const existing = completedSaveOperations.get(operationId);
  if (existing) {
    if (existing.fingerprint !== fingerprint) {
      throw new Error(
        "A save operation ID cannot be reused with different changes.",
      );
    }
    return existing;
  }

  const operation = {
    fingerprint,
    completedComponents: new Map<string, number>(),
    result: null,
  };
  completedSaveOperations.set(operationId, operation);
  return operation;
}

async function appendEmployeeRequestsToOutputTable(
  requests: BridgeRow[],
  flightOnly = false,
  writeReturningEmployeeRole = false,
) {
  if (requests.length === 0) return 0;

  const firstIndex = readOutputEmployeeNumbers().length;

  await LFForm.addRow({ fieldId: FIELD_IDS.output.table }, requests.length);

  const fieldWrites = [];
  for (let offset = 0; offset < requests.length; offset++) {
    const request = requests[offset] ?? {};
    const index = firstIndex + offset;
    if (flightOnly) {
      fieldWrites.push(
        setOutputFieldValue(
          "employeeNumber",
          FIELD_IDS.output.columns.employeeNumber,
          index,
          String(request.Employee_Number ?? ""),
        ),
        setOutputFieldValue(
          "flightNumber",
          FIELD_IDS.output.columns.flightNumber,
          index,
          requestTextOrDefault(request.Flight_Number, "TBD"),
        ),
        setOutputFieldValue(
          "carrier",
          FIELD_IDS.output.columns.carrier,
          index,
          String(request.Flight_Carrier ?? ""),
        ),
        setOutputFieldValue(
          "origin",
          FIELD_IDS.output.columns.origin,
          index,
          String(request.Flight_Origin ?? ""),
        ),
        setOutputFieldValue(
          "destination",
          FIELD_IDS.output.columns.destination,
          index,
          String(request.Flight_Destination ?? ""),
        ),
        setOutputFieldValue(
          "flightDateTime",
          FIELD_IDS.output.columns.flightDateTime,
          index,
          requestDateTime(request.Flight_DateTime),
        ),
      );
      continue;
    }

    fieldWrites.push(
      setOutputFieldValue(
        "employeeNumber",
        FIELD_IDS.output.columns.employeeNumber,
        index,
        String(request.Employee_Number ?? ""),
      ),
      setOutputFieldValue(
        "status",
        FIELD_IDS.output.columns.status,
        index,
        requestTextOrDefault(request.Request_Status, "Cancel"),
      ),
      setOutputFieldValue(
        "farm",
        FIELD_IDS.output.columns.farm,
        index,
        requestTextOrDefault(request.Farm, "TBD"),
      ),
      setOutputFieldValue(
        "preferredArrival",
        FIELD_IDS.output.columns.preferredArrival,
        index,
        requestDateTime(request.Preferred_Arrival_By),
      ),
      setOutputFieldValue(
        "flightNumber",
        FIELD_IDS.output.columns.flightNumber,
        index,
        requestTextOrDefault(request.Flight_Number, "TBD"),
      ),
      setOutputFieldValue(
        "carrier",
        FIELD_IDS.output.columns.carrier,
        index,
        String(request.Flight_Carrier ?? ""),
      ),
      setOutputFieldValue(
        "origin",
        FIELD_IDS.output.columns.origin,
        index,
        String(request.Flight_Origin ?? ""),
      ),
      setOutputFieldValue(
        "destination",
        FIELD_IDS.output.columns.destination,
        index,
        String(request.Flight_Destination ?? ""),
      ),
      setOutputFieldValue(
        "flightDateTime",
        FIELD_IDS.output.columns.flightDateTime,
        index,
        requestDateTime(request.Flight_DateTime),
      ),
      setOutputFieldValue(
        "rate",
        FIELD_IDS.output.columns.rate,
        index,
        String(request.Rate ?? ""),
      ),
    );
    if (
      writeReturningEmployeeRole &&
      Number(request.Employee_Number) >= 0
    ) {
      fieldWrites.push(
        setOutputFieldValue(
          "role",
          FIELD_IDS.output.columns.role,
          index,
          String(request.Role ?? ""),
        ),
      );
    }
  }

  const writeResults = await Promise.allSettled(fieldWrites);
  const failedWrite = writeResults.find(
    (result) => result.status === "rejected",
  );
  if (failedWrite) {
    const rollbackFailures = [];
    for (
      let index = firstIndex + requests.length - 1;
      index >= firstIndex;
      index--
    ) {
      try {
        await LFForm.deleteRow({ fieldId: FIELD_IDS.output.table }, index);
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

function allocateTempEmployeeNumbers(outputRows: BridgeRow[], count: number) {
  const existingNumbers = new Set();
  let nextNumber = 1;
  for (const row of outputRows) {
    const tempEmployeeNumberEntry = Object.entries(row).find(
      ([name]) =>
        name.replace(/[^a-z0-9]/gi, "").toLowerCase() === "tempemployeenumber",
    );
    const value = String(tempEmployeeNumberEntry?.[1] ?? "").trim();
    if (!value) continue;
    existingNumbers.add(value);
    const match = /^T(\d+)$/.exec(value);
    if (!match) continue;
    const number = Number(match[1]);
    if (Number.isSafeInteger(number)) {
      nextNumber = Math.max(nextNumber, number + 1);
    }
  }

  const identifiers = [];
  for (let index = 0; index < count; index++) {
    if (!Number.isSafeInteger(nextNumber)) {
      throw new Error("Cannot allocate a unique temporary employee number.");
    }
    let identifier = `T${nextNumber}`;
    while (existingNumbers.has(identifier)) {
      nextNumber++;
      if (!Number.isSafeInteger(nextNumber)) {
        throw new Error("Cannot allocate a unique temporary employee number.");
      }
      identifier = `T${nextNumber}`;
    }
    identifiers.push(identifier);
    existingNumbers.add(identifier);
    nextNumber++;
  }
  return identifiers;
}

async function appendAdditionalWorkerRequestsToOutputTable(
  requests: BridgeRow[],
  trackForRemoval = true,
) {
  if (requests.length === 0) return 0;

  const outputRows = readAdditionalWorkerOutputTable().rows;
  const firstIndex = outputRows.length;
  const tempEmployeeNumbers = allocateTempEmployeeNumbers(
    outputRows,
    requests.length,
  );
  await LFForm.addRow(
    { fieldId: FIELD_IDS.additionalWorkerOutput.table },
    requests.length,
  );

  const fieldWrites = [];
  for (let offset = 0; offset < requests.length; offset++) {
    const request = requests[offset];
    const index = firstIndex + offset;
    for (const [fieldName, fieldId, value] of [
      [
        "worksite",
        FIELD_IDS.additionalWorkerOutput.columns.worksite,
        request.Worksite,
      ],
      ["role", FIELD_IDS.additionalWorkerOutput.columns.role, request.Role],
      [
        "workProgram",
        FIELD_IDS.additionalWorkerOutput.columns.workProgram,
        request.WorkProgram,
      ],
      ["rate", FIELD_IDS.additionalWorkerOutput.columns.rate, request.Rate],
      [
        "firstName",
        FIELD_IDS.additionalWorkerOutput.columns.firstName,
        request.FirstName,
      ],
      [
        "lastName",
        FIELD_IDS.additionalWorkerOutput.columns.lastName,
        request.LastName,
      ],
      [
        "tempEmployeeNumber",
        FIELD_IDS.additionalWorkerOutput.columns.tempEmployeeNumber,
        tempEmployeeNumbers[offset],
      ],
      [
        "status",
        FIELD_IDS.additionalWorkerOutput.columns.status,
        requestTextOrDefault(request.Status, "Pending"),
      ],
      [
        "referrer",
        FIELD_IDS.additionalWorkerOutput.columns.referrer,
        request.Referrer,
      ],
      [
        "phoneNumber",
        FIELD_IDS.additionalWorkerOutput.columns.phoneNumber,
        request.PhoneNumber,
      ],
      ["email", FIELD_IDS.additionalWorkerOutput.columns.email, request.Email],
      [
        "gender",
        FIELD_IDS.additionalWorkerOutput.columns.gender,
        request.Gender,
      ],
    ] as Array<[string, number, unknown]>) {
      fieldWrites.push(setOutputFieldValue(fieldName, fieldId, index, value));
    }
  }

  const writeResults = await Promise.allSettled(fieldWrites);
  const failedWrite = writeResults.find(
    (result) => result.status === "rejected",
  );
  if (failedWrite) {
    const rollbackFailures = [];
    for (
      let index = firstIndex + requests.length - 1;
      index >= firstIndex;
      index--
    ) {
      try {
        await LFForm.deleteRow(
          { fieldId: FIELD_IDS.additionalWorkerOutput.table },
          index,
        );
      } catch (error) {
        rollbackFailures.push({ index, error });
      }
    }
    if (rollbackFailures.length) {
      console.error(
        "[LF bridge] failed to roll back incomplete additional-worker rows",
        {
          firstIndex,
          rowCount: requests.length,
          rollbackFailures,
        },
      );
      throw new AggregateError(
        [failedWrite.reason, ...rollbackFailures.map(({ error }) => error)],
        "Additional-worker writes failed and incomplete rows could not be fully removed.",
      );
    }
    throw failedWrite.reason;
  }

  if (trackForRemoval) {
    for (let offset = 0; offset < requests.length; offset++) {
      additionalWorkerOutputRowIndices.set(
        requests[offset].Employee_Number as string,
        firstIndex + offset,
      );
    }
  }
  return requests.length;
}

async function writeApprovalDecisionsToOutputTable(requests: BridgeRow[]) {
  if (requests.length === 0) return 0;

  const table = readApprovalOutputTable();
  const employeeNumbers = readTableColumnValues(
    table,
    FIELD_IDS.approvalsOutput.columns.employeeNumber,
    "approval output table",
  ).map(tableFieldText);
  const statuses = readTableColumnValues(
    table,
    FIELD_IDS.approvalsOutput.columns.status,
    "approval output table",
  );
  const existingRowsByEmployee = new Map<string, number[]>();
  for (let index = 0; index < employeeNumbers.length; index++) {
    const employeeNumber = employeeNumbers[index];
    if (!employeeNumber) continue;
    const indices = existingRowsByEmployee.get(employeeNumber) ?? [];
    indices.push(index);
    existingRowsByEmployee.set(employeeNumber, indices);
  }

  const seenEmployees = new Set();
  const rowsToAdd: BridgeRow[] = [];
  const rowsToUpdate: Array<{ index: number; previousStatus: string; request: BridgeRow }> = [];
  for (const request of requests) {
    const employeeNumber = String(request.Employee_Number ?? "").trim();
    if (seenEmployees.has(employeeNumber)) {
      throw new Error(
        `Approval save contains duplicate employee number ${employeeNumber}.`,
      );
    }
    seenEmployees.add(employeeNumber);
    const existingIndices = existingRowsByEmployee.get(employeeNumber);
    if (existingIndices?.length) {
      for (const index of existingIndices) {
        rowsToUpdate.push({
          index,
          previousStatus: tableFieldText(statuses[index]),
          request,
        });
      }
    } else {
      rowsToAdd.push(request);
    }
  }

  const firstAddedIndex = table.rows.length;
  if (rowsToAdd.length > 0) {
    await LFForm.addRow(
      { fieldId: FIELD_IDS.approvalsOutput.table },
      rowsToAdd.length,
    );
  }
  const fieldWrites = rowsToUpdate.map(({ index, request }) =>
    setOutputFieldValue(
      "approvalStatus",
      FIELD_IDS.approvalsOutput.columns.status,
      index,
      request.Status,
    ),
  );
  for (let offset = 0; offset < rowsToAdd.length; offset++) {
    const request = rowsToAdd[offset];
    const index = firstAddedIndex + offset;
    fieldWrites.push(
      setOutputFieldValue(
        "approvalEmployeeNumber",
        FIELD_IDS.approvalsOutput.columns.employeeNumber,
        index,
        request.Employee_Number,
      ),
      setOutputFieldValue(
        "approvalStatus",
        FIELD_IDS.approvalsOutput.columns.status,
        index,
        request.Status,
      ),
    );
  }

  const writeResults = await Promise.allSettled(fieldWrites);
  const failedWrite = writeResults.find(
    (result) => result.status === "rejected",
  );
  if (failedWrite) {
    const rollbackFailures = [];
    const statusRollbackResults = await Promise.allSettled(
      rowsToUpdate.map(({ index, previousStatus }) =>
        setOutputFieldValue(
          "approvalStatusRollback",
          FIELD_IDS.approvalsOutput.columns.status,
          index,
          previousStatus,
        ),
      ),
    );
    statusRollbackResults.forEach((result, index) => {
      if (result.status === "rejected") {
        rollbackFailures.push({
          index: rowsToUpdate[index].index,
          error: result.reason,
        });
      }
    });
    for (
      let index = firstAddedIndex + rowsToAdd.length - 1;
      index >= firstAddedIndex;
      index--
    ) {
      try {
        await LFForm.deleteRow(
          { fieldId: FIELD_IDS.approvalsOutput.table },
          index,
        );
      } catch (error) {
        rollbackFailures.push({ index, error });
      }
    }
    if (rollbackFailures.length) {
      console.error(
        "[LF bridge] failed to roll back incomplete approval decisions",
        {
          firstAddedIndex,
          rowCount: rowsToAdd.length,
          rollbackFailures,
        },
      );
      throw new AggregateError(
        [failedWrite.reason, ...rollbackFailures.map(({ error }) => error)],
        "Approval writes failed and incomplete changes could not be fully rolled back.",
      );
    }
    throw failedWrite.reason;
  }

  return requests.length;
}

async function writeSaveComponents(changes: SaveChanges, operation: SaveOperation, role: string) {
  const componentResults: Record<string, number> = {};
  const discardedComponents: string[] = [];
  for (const [component, data] of Object.entries(changes)) {
    if (operation.completedComponents.has(component)) {
      componentResults[component] =
        operation.completedComponents.get(component)!;
      continue;
    }

    if (component === "approvals") {
      const rowsSaved = await writeApprovalDecisionsToOutputTable(
        data.requests,
      );
      operation.completedComponents.set(component, rowsSaved);
      componentResults[component] = rowsSaved;
      const savedEmployeeNumbers = new Set(
        data.requests.map((request) => String(request.Employee_Number)),
      );
      pendingReviewRequests = pendingReviewRequests.filter(
        (request) =>
          request.__approval !== true ||
          !savedEmployeeNumbers.has(String(request.Employee_Number)),
      );
      pendingReviewRequests = pendingReviewRequests.concat(
        data.requests.map((request) => ({ ...request, __approval: true })),
      );
      console.info("[LF bridge] approval decisions saved to the form", {
        component,
        rowsSaved,
      });
      continue;
    }

    if (component === "employeeRequests") {
      const pendingRequests = data.requests.filter(
        (request) => Number(request.Employee_Number) < 0,
      );
      const employeeRequests = data.requests.filter(
        (request) => Number(request.Employee_Number) >= 0,
      );
      const pendingFlightRequests = pendingRequests.filter(
        hasEmployeeFlightData,
      );
      const employeeRowsKey = "employeeRequests:employees";
      const pendingFlightRowsKey = "employeeRequests:pendingFlights";
      const pendingRowsKey = "employeeRequests:pendingWorkers";
      if (!operation.completedComponents.has(employeeRowsKey)) {
        operation.completedComponents.set(
          employeeRowsKey,
          await appendEmployeeRequestsToOutputTable(
            employeeRequests,
            false,
            role === "Manager" || role === "SeniorManager",
          ),
        );
      }
      if (!operation.completedComponents.has(pendingFlightRowsKey)) {
        operation.completedComponents.set(
          pendingFlightRowsKey,
          await appendEmployeeRequestsToOutputTable(
            pendingFlightRequests,
            true,
          ),
        );
      }
      if (!operation.completedComponents.has(pendingRowsKey)) {
        operation.completedComponents.set(
          pendingRowsKey,
          await appendAdditionalWorkerRequestsToOutputTable(
            pendingRequests,
            false,
          ),
        );
      }
      const rowsSaved =
        operation.completedComponents.get(employeeRowsKey)! +
        operation.completedComponents.get(pendingFlightRowsKey)! +
        operation.completedComponents.get(pendingRowsKey)!;
      operation.completedComponents.set(component, rowsSaved);
      componentResults[component] = rowsSaved;
      pendingReviewRequests = pendingReviewRequests.concat(data.requests);
      console.info("[LF bridge] save component written to the form", {
        component,
        rowsSaved,
        employeeRows: employeeRequests.length,
        pendingFlightRows: pendingFlightRequests.length,
        pendingWorkerRows: pendingRequests.length,
      });
      continue;
    }

    const rowsSaved =
      component === "additionalWorkers"
        ? await appendAdditionalWorkerRequestsToOutputTable(data.requests)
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
      console.info("[LF bridge] save component has no rows to write", {
        component,
      });
    }
  }
  return { components: componentResults, discardedComponents };
}

async function removeTemporaryWorkerRows(employeeNumbers: unknown[]) {
  const requestedNumbers = [
    ...new Set(employeeNumbers.map((value) => String(value).trim())),
  ];
  if (
    requestedNumbers.some(
      (value) =>
        !value || !Number.isFinite(Number(value)) || Number(value) >= 0,
    )
  ) {
    throw new Error(
      "Temporary worker removals require negative employee numbers.",
    );
  }

  const requestedSet = new Set(requestedNumbers);
  const missingNumbers = requestedNumbers.filter(
    (value) => !additionalWorkerOutputRowIndices.has(value),
  );
  if (missingNumbers.length) {
    throw new Error(
      `Could not find saved worker row(s): ${missingNumbers.join(", ")}.`,
    );
  }

  const indicesToDelete = requestedNumbers
    .map((value) => additionalWorkerOutputRowIndices.get(value)!)
    .sort((left, right) => right - left);
  for (const index of indicesToDelete) {
    await LFForm.deleteRow(
      { fieldId: FIELD_IDS.additionalWorkerOutput.table },
      index,
    );
  }

  for (const [employeeNumber, rowIndex] of additionalWorkerOutputRowIndices) {
    if (requestedSet.has(employeeNumber)) {
      additionalWorkerOutputRowIndices.delete(employeeNumber);
      continue;
    }
    const deletedBeforeRow = indicesToDelete.filter(
      (deletedIndex) => deletedIndex < rowIndex,
    ).length;
    if (deletedBeforeRow > 0) {
      additionalWorkerOutputRowIndices.set(
        employeeNumber,
        rowIndex - deletedBeforeRow,
      );
    }
  }

  pendingReviewRequests = pendingReviewRequests.filter(
    (request) =>
      !requestedSet.has(String(request.Employee_Number ?? "").trim()),
  );
  return requestedNumbers.length;
}

function requestActionSection(role: string) {
  if (role === "Manager" || role === "SeniorManager") return "Rehire";
  if (role === "HR") return "Flight";
  throw new Error(
    "Cannot action request workflows without a recognized user role.",
  );
}

function newHireRequestActionSection(role: string) {
  if (role === "Manager" || role === "SeniorManager")
    return "ManagerHireRequest";
  if (role === "HR") return "Flight";
  throw new Error(
    "Cannot action new-hire requests without a recognized user role.",
  );
}

async function updateActionedSectionsAfterSave(
  role: string,
  changes: SaveChanges,
  componentResults: Record<string, number>,
) {
  const updates: Record<string, boolean> = {};
  const employeeRequests = changes.employeeRequests?.requests ?? [];
  const hasSavedEmployeeRequests = (componentResults.employeeRequests ?? 0) > 0;
  const hasSavedExistingEmployeeRows =
    hasSavedEmployeeRequests &&
    employeeRequests.some((request) => Number(request.Employee_Number) >= 0);
  const hasSavedPendingWorkerRows =
    hasSavedEmployeeRequests &&
    employeeRequests.some((request) => Number(request.Employee_Number) < 0);
  const hasSavedAdditionalWorkerRequests =
    (componentResults.additionalWorkers ?? 0) > 0;
  const hasSavedApprovalDecisions = (componentResults.approvals ?? 0) > 0;

  if (
    (role === "Manager" || role === "SeniorManager") &&
    hasSavedExistingEmployeeRows
  ) {
    updates[requestActionSection(role)] = true;
  }
  if (role === "SeniorManager" && hasSavedApprovalDecisions) {
    updates.Approval = true;
  }
  if (role === "Manager" || role === "SeniorManager") {
    if (hasSavedPendingWorkerRows || hasSavedAdditionalWorkerRequests) {
      updates[newHireRequestActionSection(role)] = true;
    }
  } else if (
    role === "HR" &&
    (hasSavedEmployeeRequests || hasSavedAdditionalWorkerRequests)
  ) {
    updates[newHireRequestActionSection(role)] = true;
  }
  await updateSectionsActioned(updates);
}

async function updateRequestActionedSectionFromOutput() {
  const outputEmployeeNumbers = readOutputEmployeeNumbers()
    .map(tableFieldText)
    .filter(Boolean);
  const hasEmployeeRows = outputEmployeeNumbers.some(
    (value) => Number.isFinite(Number(value)) && Number(value) >= 0,
  );
  const hasAnyEmployeeOutputRows = outputEmployeeNumbers.length > 0;
  const hasAdditionalWorkerRows = readAdditionalWorkerOutputTable().rows.some(
    (row) => Object.values(row).some((value) => Boolean(tableFieldText(value))),
  );
  const role = readUserRole();
  const updates =
    role === "Manager" || role === "SeniorManager"
      ? {
          [requestActionSection(role)]: hasEmployeeRows,
          [newHireRequestActionSection(role)]: hasAdditionalWorkerRows,
        }
      : {
          [requestActionSection(role)]:
            hasAnyEmployeeOutputRows || hasAdditionalWorkerRows,
        };
  await updateSectionsActioned(updates);
}

window.addEventListener("message", (event) => {
  if (
    event.origin !== TABULATOR_ORIGIN ||
    event.source !== tabulatorWindow ||
    event.data?.type !== "employee-tabulator:table-schema-report"
  ) {
    return;
  }

  const report = event.data.report;
  if (!report || typeof report !== "object") {
    console.error(
      "[LF bridge] received an invalid table schema report from the app",
    );
    return;
  }
  if (report.metadataMissing) {
    console.warn("[LF bridge] app did not receive table column metadata");
  } else {
    const mismatches = Array.isArray(report.tables) ? report.tables : [];
    const unverifiedTables = Array.isArray(report.unverifiedTables)
      ? report.unverifiedTables
      : [];
    if (mismatches.length > 0) {
      console.warn(
        "[LF bridge] app reported table column mismatches",
        mismatches,
      );
    } else {
      console.info("[LF bridge] app table column check passed");
    }
    if (unverifiedTables.length > 0) {
      console.info("[LF bridge] app could not verify columns in empty tables", {
        tables: unverifiedTables,
      });
    }
  }
});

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

  tabulatorWindow = event.source as Window;
  console.info("[LF bridge] connected");
  sendDataProgress();
  sendDataToTabulator();

  if (helloTimer !== null) {
    clearInterval(helloTimer);
    helloTimer = null;
  }
});

window.addEventListener("message", async (event) => {
  const isSaveRequest =
    event.data?.type === "employee-request:save" &&
    (Array.isArray(event.data.requests) ||
      (event.data.changes && typeof event.data.changes === "object"));
  const isWorkerRemoval =
    event.data?.type === "employee-request:remove-temporary-workers" &&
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
      saveOperationId =
        typeof event.data.operationId === "string" &&
        event.data.operationId.trim()
          ? event.data.operationId.trim()
          : `legacy-${Date.now()}-${++legacySaveSequence}`;
      saveOperation = getSaveOperation(saveOperationId, normalizedSave.changes);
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

    const hasPersistableRequests = Object.values(
      normalizedSave?.changes ?? {},
    ).some((data) => data.requests.length > 0);
    if (normalizedSave && saveOperation && !hasPersistableRequests) {
      const { components, discardedComponents } = await writeSaveComponents(
        normalizedSave.changes,
        saveOperation,
        normalizedSave.role,
      );
      submissionBlocked = false;
      saveOperation.result = {
        type: "employee-request:saved",
        operationId: saveOperationId,
        rowsSaved: 0,
        components,
        discardedComponents,
      };
      event.source.postMessage(saveOperation.result, TABULATOR_ORIGIN);
      return;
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
      await updateRequestActionedSectionFromOutput();
      await writeSaveSummary(buildSaveSummary(pendingReviewRequests));
      await setSubmissionStatus(true);
      submissionBlocked = false;
      event.source.postMessage(
        { type: "employee-request:workers-removed", removedCount },
        TABULATOR_ORIGIN,
      );
      return;
    }

    if (!normalizedSave || !saveOperation) {
      throw new Error("Save operation was not initialized.");
    }

    const { components: componentResults, discardedComponents } =
      await writeSaveComponents(
        normalizedSave.changes,
        saveOperation,
        normalizedSave.role,
      );
    await updateActionedSectionsAfterSave(
      normalizedSave.role,
      normalizedSave.changes,
      componentResults,
    );
    const rowsSaved = Object.values(componentResults).reduce(
      (total, componentRows) => total + componentRows,
      0,
    );
    await writeSaveSummary(buildSaveSummary(pendingReviewRequests));
    await setSubmissionStatus(true);
    submissionBlocked = false;
    saveOperation.result = {
      type: "employee-request:saved",
      operationId: saveOperationId,
      rowsSaved,
      components: componentResults,
      discardedComponents,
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
    if (helloTimer !== null) clearInterval(helloTimer);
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
  { fieldId: FIELD_IDS.employeeTable.ready },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("doNotHireList");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.doNotHireList.ready },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("employeePii");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.employeePii.ready },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("employeeWorkprograms");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.employeeWorkprograms.ready },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("flightTable");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.flight.ready },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("worksites");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.worksites.ready },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("pendingWorkerRequests");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.pendingWorkerRequests.ready },
);

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("role");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.request.role },
);
