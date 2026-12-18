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
type SaveChanges = Record<string, {
  requests: BridgeRow[];
  groups?: BridgeRow[];
  assignments?: BridgeRow[];
}>;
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
  employeeTable: { table: 93 },
  doNotHireList: { table: 186 },
  employeePii: { table: 123 },
  employeeWorkprograms: { table: 124 },
  sectionsActioned: 150,
  managementInput: { table: 190 },
  transferGroups: { table: 234 },
  worksites: {
    table: 111,
  },
  request: { role: 110, userName: 171 },
});

const OUTPUT_SET_ROOT = 211;
const TRANSFER_GROUPS_OUTPUT_ROOT = 241;
const TRANSFER_GROUP_COLUMNS = [
  "transfergroupid",
  "transfertype",
  "business",
  "slots",
  "startdate",
  "enddate",
] as const;
const TRANSFER_GROUP_TYPES = ["Spring", "Season End"] as const;
const DELETED_TRANSFER_TYPE = "Deleted";
const RETURNING_TRANSFER_STATUS = "Transfer - Returning";
const NOT_RETURNING_TRANSFER_STATUS = "Transfer - Not Returning";
const MAX_TRANSFER_WORKERS_PER_GROUP = 100;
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
  "Transfer",
  "Join",
];
const JOIN_REQUEST_STATUS = "Join";
const JOIN_MERGE_FIELDS: Record<string, string> = {
  requester: "Requester",
  referrer: "Referrer",
  requestedworkprogram: "Requested_WorkProgram",
  farm: "Farm",
  role: "Role",
  rate: "Rate",
  requestedarrival: "Requested_Arrival",
  phonenumber: "Phone_Number",
  email: "Email",
  flightnumber: "Flight_Number",
  flightcarrier: "Flight_Carrier",
  flightorigin: "Flight_Origin",
  flightdestination: "Flight_Destination",
  flightdate: "Flight_DateTime",
  transfergroupid: "TransferGroupID",
  gender: "Gender",
};
const DATA_COMPONENTS = Object.freeze({
  employeeTable: {
    table: FIELD_IDS.employeeTable.table,
  },
  doNotHireList: {
    table: FIELD_IDS.doNotHireList.table,
  },
  employeePii: {
    table: FIELD_IDS.employeePii.table,
  },
  employeeWorkprograms: {
    table: FIELD_IDS.employeeWorkprograms.table,
  },
  managementInput: {
    table: FIELD_IDS.managementInput.table,
  },
  transferGroups: {
    table: FIELD_IDS.transferGroups.table,
    roles: ["HR"],
  },
  worksites: {
    table: FIELD_IDS.worksites.table,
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
  transfers: { roles: ["HR"], saveEnabled: true },
  join: { roles: ["HR"], saveEnabled: true },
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

// Laserfiche cannot null a DateTime, so a cleared flight date stores this placeholder.
const BLANK_DATE_TIME = { dateStr: "1900-01-01", timeStr: "12:00:00 PM" };

function isBlankDateTimePlaceholder(value: unknown): boolean {
  const date = value && typeof value === "object"
    ? (value as BridgeRow).dateStr
    : value;
  return typeof date === "string" && /^1900-01-01(?:$|[T ])/.test(date.trim());
}

function toTabulatorData(
  input: unknown,
  tableName: string,
  filterBlankRows = false,
  preserveDateTimePlaceholders = false,
): TableData {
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
      row[field] = !preserveDateTimePlaceholders && isBlankDateTimePlaceholder(component.data)
        ? ""
        : component.data ?? "";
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
const additionalWorkerOutputRowIndices = new Map<
  string,
  { index: number; outputEmployeeNumber: string }
>();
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
  return readManagementRows();
}

function readManagementRows() {
  const rawValues = LFForm.getFieldValues({ fieldId: FIELD_IDS.managementInput.table });
  const table = toTabulatorData(rawValues, "managementInput", true);
  discoverRootFieldMap(FIELD_IDS.managementInput.table, table);
  return table.rows;
}

function discoverTransferGroupFieldMap(rootId: number, table: TableData) {
  const columnsByKey = new Map<string, TableColumn>();
  for (const column of table.columns) {
    const key = outputLabelKey(column.title);
    if (!(TRANSFER_GROUP_COLUMNS as readonly string[]).includes(key)) continue;
    if (columnsByKey.has(key)) {
      throw new Error(
        `Table ${rootId} has multiple columns matching "${column.title}".`,
      );
    }
    if (rootId === TRANSFER_GROUPS_OUTPUT_ROOT && column.fieldId == null) {
      throw new Error(
        `Table ${rootId} column "${column.title}" has no component field ID.`,
      );
    }
    columnsByKey.set(key, column);
  }
  const missingColumns = TRANSFER_GROUP_COLUMNS.filter(
    (key) => !columnsByKey.has(key),
  );
  if (missingColumns.length) {
    throw new Error(
      `Table ${rootId} is missing required column(s): ${missingColumns.join(", ")}.`,
    );
  }

  for (const key of ["startdate", "enddate"]) {
    const column = columnsByKey.get(key)!;
    const metadata = table.columnMetadata.find(
      ({ label }) => outputLabelKey(label) === key,
    );
    const componentType = metadata?.componentType
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase();
    if (!componentType || !["date", "datetime"].includes(componentType)) {
      throw new Error(
        `Table ${rootId} column "${column.title}" must have component type Date or DateTime.`,
      );
    }
  }
  return columnsByKey;
}

function transferGroupFromRow(
  row: BridgeRow,
  columnsByKey: Map<string, TableColumn>,
): BridgeRow {
  return Object.fromEntries(
    TRANSFER_GROUP_COLUMNS.map((key) => {
      const field = columnsByKey.get(key)!.field;
      return [
        {
          transfergroupid: "TransferGroupID",
          transfertype: "TransferType",
          business: "Business",
          slots: "Slots",
          startdate: "StartDate",
          enddate: "EndDate",
        }[key],
        row[field] ?? "",
      ];
    }),
  );
}

function readTransferGroupTables() {
  const inputTable = toTabulatorData(
    LFForm.getFieldValues({ fieldId: FIELD_IDS.transferGroups.table }),
    "transferGroups",
    true,
  );
  const outputTable = toTabulatorData(
    LFForm.getFieldValues({ fieldId: TRANSFER_GROUPS_OUTPUT_ROOT }),
    "transferGroupsOutput",
  );
  const inputColumnsByKey = discoverTransferGroupFieldMap(
    FIELD_IDS.transferGroups.table,
    inputTable,
  );
  const outputColumnsByKey = discoverTransferGroupFieldMap(
    TRANSFER_GROUPS_OUTPUT_ROOT,
    outputTable,
  );
  const schemaFor = (table: TableData) =>
    table.columnMetadata
      .map(({ label, componentType }) => ({ label, componentType }))
      .sort((left, right) =>
        `${left.label}\u0000${left.componentType}`.localeCompare(
          `${right.label}\u0000${right.componentType}`,
        ),
      );
  if (JSON.stringify(schemaFor(inputTable)) !== JSON.stringify(schemaFor(outputTable))) {
    throw new Error(
      "Transfer_Groups (234) and Transfer_Groups_Output (241) must have matching column labels and component types.",
    );
  }
  return {
    inputTable,
    outputTable,
    inputColumnsByKey,
    outputColumnsByKey,
  };
}

function readTransferGroupRows() {
  const {
    inputTable,
    outputTable,
    inputColumnsByKey,
    outputColumnsByKey,
  } = readTransferGroupTables();
  const groups = new Map<string, BridgeRow>();
  const outputGroupIds = new Set<string>();
  for (const row of inputTable.rows) {
    const group = transferGroupFromRow(row, inputColumnsByKey);
    const id = tableFieldText(group.TransferGroupID);
    if (!id) continue;
    if (groups.has(id)) {
      throw new Error(`Transfer_Groups (234) contains duplicate TransferGroupID ${id}.`);
    }
    groups.set(id, group);
  }
  for (const row of outputTable.rows) {
    const group = transferGroupFromRow(row, outputColumnsByKey);
    const id = tableFieldText(group.TransferGroupID);
    if (!id) continue;
    if (outputGroupIds.has(id)) {
      throw new Error(
        `Transfer_Groups_Output (241) contains duplicate TransferGroupID ${id}.`,
      );
    }
    outputGroupIds.add(id);
    if (tableFieldText(group.TransferType) === DELETED_TRANSFER_TYPE) {
      groups.delete(id);
      continue;
    }
    groups.set(id, group);
  }
  return [...groups.values()];
}

function readTransferEmployeeAssignments() {
  const { inputTable, outputTable, inputColumnsByKey, columnsByKey } =
    readOutputSetTables();
  const employeeColumn = inputColumnsByKey.get("employeenumber")!;
  const inputTransferGroupColumn = inputColumnsByKey.get("transfergroupid")!;
  const outputEmployeeColumn = columnsByKey.get("employeenumber")!;
  const outputTransferGroupColumn = columnsByKey.get("transfergroupid")!;
  const employees = new Map<string, string>();
  const outputEmployeeNumbers = new Set<string>();
  for (const row of inputTable.rows) {
    const employeeNumber = tableFieldText(row[employeeColumn.field]);
    if (!employeeNumber) continue;
    if (employees.has(employeeNumber)) {
      throw new Error(
        `Employee management input contains duplicate Employee_Number ${employeeNumber}.`,
      );
    }
    employees.set(
      employeeNumber,
      tableFieldText(row[inputTransferGroupColumn.field]),
    );
  }
  for (const row of outputTable.rows) {
    const employeeNumber = tableFieldText(row[outputEmployeeColumn.field]);
    if (!employeeNumber) continue;
    if (outputEmployeeNumbers.has(employeeNumber)) {
      throw new Error(
        `Employee management output contains duplicate Employee_Number ${employeeNumber}.`,
      );
    }
    outputEmployeeNumbers.add(employeeNumber);
    if (employees.has(employeeNumber)) {
      employees.set(
        employeeNumber,
        tableFieldText(row[outputTransferGroupColumn.field]),
      );
    }
  }
  return [...employees]
    .filter(([, groupId]) => groupId)
    .map(([employeeNumber, groupId]) => ({
      Employee_Number: employeeNumber,
      TransferGroupID: groupId,
    }));
}

function readTransferEligibleEmployeeNumbers() {
  const { inputTable, outputTable, inputColumnsByKey, columnsByKey } =
    readOutputSetTables();
  const employeeColumn = inputColumnsByKey.get("employeenumber")!;
  const requestStatusColumn = inputColumnsByKey.get("requeststatus")!;
  const outputEmployeeColumn = columnsByKey.get("employeenumber")!;
  const outputRequestStatusColumn = columnsByKey.get("requeststatus")!;
  const requestStatuses = new Map<string, string>();
  for (const row of inputTable.rows) {
    const employeeNumber = tableFieldText(row[employeeColumn.field]);
    if (employeeNumber) {
      requestStatuses.set(
        employeeNumber,
        tableFieldText(row[requestStatusColumn.field]),
      );
    }
  }
  for (const row of outputTable.rows) {
    const employeeNumber = tableFieldText(row[outputEmployeeColumn.field]);
    if (employeeNumber && requestStatuses.has(employeeNumber)) {
      requestStatuses.set(
        employeeNumber,
        tableFieldText(row[outputRequestStatusColumn.field]),
      );
    }
  }

  const workProgramsByEmployee = readEmployeeWorkprogramsByEmployee();
  return new Set(
    [...requestStatuses]
      .filter(([employeeNumber, requestStatus]) => {
        const numericEmployeeNumber = Number(employeeNumber);
        const workProgram = (
          workProgramsByEmployee.get(employeeNumber) ?? ""
        ).trim().toLowerCase();
        const isEditableWorkProgram = workProgram === "lmia" ||
          workProgram === "seasonal" ||
          workProgram.includes("temporary");
        return Number.isSafeInteger(numericEmployeeNumber) &&
          numericEmployeeNumber >= 0 &&
          requestStatus === "Arrived" &&
          isEditableWorkProgram &&
          workProgram.includes("sawp");
      })
      .map(([employeeNumber]) => employeeNumber),
  );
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
  const employeeColumn = table.columns.find(({ field }) =>
    field.replace(/[^a-z0-9]/gi, "").toLowerCase() === "employeenumber",
  );
  if (!employeeColumn && table.rows.length) {
    throw new Error("The Do Not Hire list does not contain EmployeeNumber.");
  }
  return table.rows.map((row) => employeeColumn ? row[employeeColumn.field] : "")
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

function readEmployeeWorkprogramsByEmployee() {
  const workProgramsByEmployee = new Map<string, string>();
  for (const row of readEmployeeWorkprogramRows()) {
    const employeeNumber = tableFieldText(
      Object.entries(row).find(([field]) =>
        outputLabelKey(field) === "employeenumber",
      )?.[1],
    );
    const workProgram = tableFieldText(
      Object.entries(row).find(([field]) =>
        outputLabelKey(field) === "workprogram",
      )?.[1],
    );
    if (employeeNumber) workProgramsByEmployee.set(employeeNumber, workProgram);
  }
  return workProgramsByEmployee;
}

const OUTPUT_FIELD_KEYS = [
  "employeenumber",
  "requeststatus",
  "requester",
  "referrer",
  "requestedworkprogram",
  "farm",
  "role",
  "rate",
  "requestedarrival",
  "firstname",
  "lastname",
  "phonenumber",
  "email",
  "flightnumber",
  "flightcarrier",
  "flightorigin",
  "flightdestination",
  "flightdate",
  "transfergroupid",
  "gender",
] as const;

function outputLabelKey(label: string) {
  const key = label.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return key === "requestedworkprogra" ? "requestedworkprogram" : key;
}

function discoverRootFieldMap(rootId: number, table: TableData) {
  const columnsByKey = new Map<string, TableColumn>();
  for (const column of table.columns) {
    const key = outputLabelKey(column.title);
    if (!OUTPUT_FIELD_KEYS.includes(key as typeof OUTPUT_FIELD_KEYS[number])) {
      continue;
    }
    if (columnsByKey.has(key)) {
      throw new Error(
        `Set root ${rootId} has multiple columns matching "${column.title}".`,
      );
    }
    if (rootId === OUTPUT_SET_ROOT && column.fieldId == null) {
      throw new Error(
        `Set root ${rootId} column "${column.title}" has no component field ID.`,
      );
    }
    columnsByKey.set(key, column);
  }
  const missingFields = OUTPUT_FIELD_KEYS.filter(
    (key) => !columnsByKey.has(key),
  );
  if (missingFields.length) {
    throw new Error(
      `Set root ${rootId} is missing required column(s): ${missingFields.join(", ")}.`,
    );
  }

  for (const [key, expectedType] of [
    ["rate", "number"],
    ["requestedarrival", "datetime"],
    ["flightdate", "datetime"],
  ]) {
    const column = columnsByKey.get(key)!;
    const metadata = table.columnMetadata.find(
      ({ label }) => outputLabelKey(label) === key,
    );
    if (
      !metadata ||
      metadata.componentType.replace(/[^a-z0-9]/gi, "").toLowerCase() !==
        expectedType
    ) {
      throw new Error(
        `Set root ${rootId} column "${column.title}" must have component type ${expectedType === "datetime" ? "DateTime" : "Number"}.`,
      );
    }
  }

  return columnsByKey;
}

function readOutputSetTables(preserveDateTimePlaceholders = false) {
  const inputTable = toTabulatorData(
    LFForm.getFieldValues({ fieldId: FIELD_IDS.managementInput.table }),
    "managementInput",
  );
  const outputTable = toTabulatorData(
    LFForm.getFieldValues({ fieldId: OUTPUT_SET_ROOT }),
    "employeeOutput",
    false,
    preserveDateTimePlaceholders,
  );
  const schemaFor = (table: TableData) =>
    table.columnMetadata
      .map(({ label, componentType }) => ({ label, componentType }))
      .sort((left, right) =>
        `${left.label}\u0000${left.componentType}`.localeCompare(
          `${right.label}\u0000${right.componentType}`,
        ),
      );
  const inputSchema = schemaFor(inputTable);
  const outputSchema = schemaFor(outputTable);
  if (JSON.stringify(inputSchema) !== JSON.stringify(outputSchema)) {
    throw new Error(
      "The input set (190) and output set (211) must have exactly matching column labels and component types.",
    );
  }
  const inputColumnsByKey = discoverRootFieldMap(
    FIELD_IDS.managementInput.table,
    inputTable,
  );
  const columnsByKey = discoverRootFieldMap(OUTPUT_SET_ROOT, outputTable);

  return { inputTable, outputTable, inputColumnsByKey, columnsByKey };
}

function readOutputEmployeeNumbers() {
  const { outputTable, columnsByKey } = readOutputSetTables();
  return outputTable.rows.map((row) =>
    tableFieldText(row[columnsByKey.get("employeenumber")!.field]),
  );
}

function readAdditionalWorkerOutputTable() {
  return readOutputSetTables().outputTable;
}

function readApprovalState() {
  const { outputTable, columnsByKey } = readOutputSetTables();
  const employeeNumbers = outputTable.rows.map((row) =>
    tableFieldText(row[columnsByKey.get("employeenumber")!.field]),
  );
  const statuses = outputTable.rows.map((row) =>
    tableFieldText(row[columnsByKey.get("requeststatus")!.field]),
  );
  const decisions: Record<string, string> = {};
  const rates: Record<string, string> = {};
  for (let index = 0; index < employeeNumbers.length; index++) {
    const employeeNumber = employeeNumbers[index];
    const status = statuses[index];
    if (
      employeeNumber &&
      ["Approved", "Management Refusal"].includes(status)
    ) {
      decisions[employeeNumber] = status;
      rates[employeeNumber] = tableFieldText(
        outputTable.rows[index]![columnsByKey.get("rate")!.field],
      );
    }
  }
  return { decisions, rates };
}

function readPendingWorkerRequestRows(managementRows = readManagementRows()): BridgeRow[] {
  return managementRows.filter((row) => {
    const employeeNumber = String(row.Employee_Number ?? "").trim();
    return employeeNumber !== "" && Number.isInteger(Number(employeeNumber)) &&
      Number(employeeNumber) < 0;
  }).map(
    (request) => {
      const firstName = String(request.First_Name ?? "").trim();
      const lastName = String(request.Last_Name ?? "").trim();
      return {
        ...request,
        FirstName: firstName,
        LastName: lastName,
        PhoneNumber: request.Phone_Number,
        Worksite: request.Farm,
        WorkProgram: request.Requested_WorkProgram ?? request.Requested_WorkProgra,
        Status: request.Request_Status,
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
  const response = await sectionForm.setFieldValues(
    { fieldId: FIELD_IDS.sectionsActioned },
    { value, otherChoiceValue },
  );
  assertLfFormSuccess(response, "setFieldValues(Sections_Actioned)");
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

function omitGender(row: BridgeRow): BridgeRow {
  const result = { ...row };
  delete result.Gender;
  return result;
}

function buildEmployeeRequestsTabData(
  role: string,
  pendingWorkerRequests: BridgeRow[],
  managementRows: BridgeRow[],
) {
  return {
    employees: readEmployeeRows(),
    doNotHireEmployeeNumbers: readDoNotHireEmployeeNumbers(),
    employeePii: role === "HR" ? readEmployeePiiRows() : [],
    employeeWorkprograms: readEmployeeWorkprogramRows(),
    flights: role === "HR"
      ? managementRows
      : managementRows.map(omitGender),
    pendingWorkerRequests,
  };
}

function buildAdditionalWorkersTabData(currentRequests: BridgeRow[]) {
  return { currentRequests };
}

function buildFlightEntryTabData() {
  return {};
}

function buildTransfersTabData() {
  return {
    groups: readTransferGroupRows(),
    assignments: readTransferEmployeeAssignments(),
  };
}

function buildTabsData(role: string) {
  const managementRows = readManagementRows();
  const allPendingWorkerRequests = readPendingWorkerRequestRows(managementRows);
  const pendingWorkerRequests = role === "HR"
    ? allPendingWorkerRequests
    : allPendingWorkerRequests.map(omitGender);
  const tabs: {
    employeeRequests: ReturnType<typeof buildEmployeeRequestsTabData>;
    additionalWorkers: ReturnType<typeof buildAdditionalWorkersTabData>;
    approvals?: { decisions: Record<string, string>; rates: Record<string, string> };
    transfers?: ReturnType<typeof buildTransfersTabData>;
    flightEntry?: Record<string, never>;
  } = {
    employeeRequests: buildEmployeeRequestsTabData(role, pendingWorkerRequests, managementRows),
    additionalWorkers: buildAdditionalWorkersTabData(pendingWorkerRequests),
  };
  if (role === "SeniorManager") {
    tabs.approvals = readApprovalState();
  }
  if (role === "HR") {
    tabs.transfers = buildTransfersTabData();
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
    .filter((name) =>
      (name !== "employeePii" || role === "HR") &&
      (name !== "transferGroups" || role === "HR"),
    )
    .map((name) => ({ name, ...DATA_COMPONENTS[name] }));
}

const DATA_COMPONENT_LABELS = Object.freeze({
  employeeTable: "Employees",
  doNotHireList: "Do Not Hire List",
  employeePii: "Employee personal details",
  employeeWorkprograms: "Employee work programs",
  managementInput: "Employee management data",
  transferGroups: "Transfer groups",
  worksites: "Worksites",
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
  if (missingComponents.includes("managementInput")) return;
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
      () => {
        initialDataSendMaxWaitTimer = null;
        sendInitialDataPackage(true);
      },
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

function validateOptionalRate(value: unknown, label: string) {
  const text = String(value ?? "").trim();
  if (text && (!Number.isFinite(Number(text)) || Number(text) < 0)) {
    throw new Error(`${label} must be a valid number or blank; negative rates are not allowed.`);
  }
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
    Status: requestTextOrDefault(request.Status, "Requested"),
    Referrer: String(request.Referrer ?? "").trim(),
    PhoneNumber: String(request.PhoneNumber ?? "").trim(),
    Email: String(request.Email ?? "").trim(),
    Gender: String(request.Gender ?? "").trim(),
  };
  const requestLabel = `Additional worker request ${index + 1}`;
  validateOptionalRate(worker.Rate, `${requestLabel} Rate`);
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
  if (Object.hasOwn(request, "Rate")) {
    validateOptionalRate(request.Rate, `${component} request ${index + 1} Rate`);
  }
  if (component === "join") {
    const employeeNumber = String(request.Employee_Number ?? "").trim();
    const anonymousNumber = String(
      request.Anonymous_Employee_Number ?? "",
    ).trim();
    if (!/^\d+$/.test(employeeNumber)) {
      throw new Error(
        `Join ${index + 1} requires a non-negative integer Employee_Number.`,
      );
    }
    if (!/^-\d+$/.test(anonymousNumber) || Number(anonymousNumber) >= 0) {
      throw new Error(
        `Join ${index + 1} requires a negative integer Anonymous_Employee_Number.`,
      );
    }
    const mergeSources = request.Merge_Field_Sources;
    if (
      mergeSources !== undefined &&
      (
        !mergeSources ||
        typeof mergeSources !== "object" ||
        Array.isArray(mergeSources)
      )
    ) {
      throw new Error(`Join ${index + 1} Merge_Field_Sources must be an object.`);
    }
    const allowedFields = new Set(Object.values(JOIN_MERGE_FIELDS));
    const normalizedMergeSources: Record<string, string> = {};
    for (const [field, source] of Object.entries(mergeSources ?? {})) {
      if (!allowedFields.has(field)) {
        throw new Error(`Join ${index + 1} has unsupported merge field ${field}.`);
      }
      if (source !== "employee" && source !== "anonymous") {
        throw new Error(
          `Join ${index + 1} source for ${field} must be employee or anonymous.`,
        );
      }
      normalizedMergeSources[field] = source;
    }
    return {
      Employee_Number: employeeNumber,
      Anonymous_Employee_Number: anonymousNumber,
      Merge_Field_Sources: normalizedMergeSources,
    };
  }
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
    if (Object.hasOwn(request, "Rate")) {
      const rate = String(request.Rate ?? "").trim();
      return { Employee_Number: employeeNumber, Status: status, Rate: rate };
    }
    return { Employee_Number: employeeNumber, Status: status };
  }
  if (component === "additionalWorkers") {
    return {
      ...normalizeAdditionalWorkerRequest(request, index, schemaVersion),
      Status: role === "SeniorManager" ? "Approved" : "Requested",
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
        if (
          !String(requestWithSource[field] ?? "").trim() &&
          (field !== "Gender" || role !== "HR" || !Object.hasOwn(request, field))
        ) {
          requestWithSource[field] = sourceRequest[field] ?? "";
        }
      }
    }
    const worker = normalizeAdditionalWorkerRequest(
      requestWithSource,
      index,
      schemaVersion,
    );
    const requestStatus = String(request.Request_Status ?? "").trim();
    worker.Status = role === "SeniorManager" ? "Approved" : "Requested";
    return {
      ...request,
      ...worker,
      ...(Object.hasOwn(request, "Request_Status")
        ? { Request_Status: requestStatus }
        : {}),
    };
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
    ) &&
    !(role === "SeniorManager" &&
      Object.hasOwn(request, "Requester") &&
      String(request.Requester ?? "").trim() === readUserName().trim())
  ) {
    const rate = returningEmployeeRatesByEmployee!.get(
      String(request.Employee_Number ?? "").trim(),
    ) ?? "";
    validateOptionalRate(rate, `Employee ${String(request.Employee_Number)} Rate`);
    return { ...request, Rate: rate };
  }
  return {
    ...request,
    ...(role === "SeniorManager" &&
        String(request.Request_Status ?? "").trim() === "Requested"
      ? { Request_Status: "Approved" }
      : {}),
  };
}

function validDateText(value: unknown): string {
  const date = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === date
    ? date
    : "";
}

function normalizeTransferChanges(component: {
  groups?: unknown;
  assignments?: unknown;
}) {
  if (!Array.isArray(component.groups) || !Array.isArray(component.assignments)) {
    throw new Error(
      'Save component "transfers" must contain groups and assignments arrays.',
    );
  }
  const groups = component.groups.map((rawGroup, index) => {
    if (!rawGroup || typeof rawGroup !== "object" || Array.isArray(rawGroup)) {
      throw new Error(`Transfer group ${index + 1} is invalid.`);
    }
    const group = rawGroup as BridgeRow;
    const id = String(group.TransferGroupID ?? "").trim();
    const transferType = String(group.TransferType ?? "").trim();
    const business = String(group.Business ?? "").trim();
    const slots = Number(group.Slots);
    const startDate = validDateText(group.StartDate);
    const endDate = String(group.EndDate ?? "").trim();
    if (!id) throw new Error(`Transfer group ${index + 1} requires TransferGroupID.`);
    if (!(TRANSFER_GROUP_TYPES as readonly string[]).includes(transferType)) {
      throw new Error(`Transfer group ${id} has an invalid TransferType.`);
    }
    if (!business) throw new Error(`Transfer group ${id} requires Business.`);
    if (
      !Number.isSafeInteger(slots) ||
      slots < 1 ||
      slots > MAX_TRANSFER_WORKERS_PER_GROUP
    ) {
      throw new Error(`Transfer group ${id} has an invalid Slots value.`);
    }
    if (!startDate) throw new Error(`Transfer group ${id} has an invalid StartDate.`);
    if (transferType === "Spring") {
      const validEndDate = validDateText(endDate);
      if (!validEndDate || validEndDate < startDate) {
        throw new Error(`Spring transfer group ${id} has an invalid EndDate.`);
      }
      return {
        TransferGroupID: id,
        TransferType: transferType,
        Business: business,
        Slots: slots,
        StartDate: startDate,
        EndDate: validEndDate,
      };
    }
    if (endDate) {
      throw new Error(`Season End transfer group ${id} must not have an EndDate.`);
    }
    return {
      TransferGroupID: id,
      TransferType: transferType,
      Business: business,
      Slots: slots,
      StartDate: startDate,
      EndDate: "",
    };
  });
  const groupsById = new Map<string, BridgeRow>();
  for (const group of groups) {
    const id = String(group.TransferGroupID);
    if (groupsById.has(id)) throw new Error(`TransferGroupID ${id} is duplicated.`);
    groupsById.set(id, group);
  }

  const assignments = component.assignments.map((rawAssignment, index) => {
    if (
      !rawAssignment ||
      typeof rawAssignment !== "object" ||
      Array.isArray(rawAssignment)
    ) {
      throw new Error(`Transfer employee assignment ${index + 1} is invalid.`);
    }
    const assignment = rawAssignment as BridgeRow;
    const employeeNumber = String(assignment.Employee_Number ?? "").trim();
    const groupId = String(assignment.TransferGroupID ?? "").trim();
    const numericEmployeeNumber = Number(employeeNumber);
    if (
      !employeeNumber ||
      !Number.isSafeInteger(numericEmployeeNumber) ||
      numericEmployeeNumber < 0
    ) {
      throw new Error(`Transfer employee assignment ${index + 1} has an invalid Employee_Number.`);
    }
    if (groupId && !groupsById.has(groupId)) {
      throw new Error(
        `Employee ${employeeNumber} references unknown TransferGroupID ${groupId}.`,
      );
    }
    const group = groupId ? groupsById.get(groupId) : undefined;
    const requestStatus = groupId
      ? String(group?.TransferType) === "Spring"
        ? RETURNING_TRANSFER_STATUS
        : NOT_RETURNING_TRANSFER_STATUS
      : "Arrived";
    return {
      Employee_Number: employeeNumber,
      TransferGroupID: groupId,
      Request_Status: requestStatus,
    };
  });
  const assignedEmployeeNumbers = new Set<string>();
  const assignedSlotsByGroup = new Map<string, number>();
  for (const assignment of assignments) {
    const employeeNumber = String(assignment.Employee_Number);
    if (assignedEmployeeNumbers.has(employeeNumber)) {
      throw new Error(`Employee ${employeeNumber} has duplicate transfer assignments.`);
    }
    assignedEmployeeNumbers.add(employeeNumber);
  }

  const { inputTable, outputTable, inputColumnsByKey, columnsByKey } =
    readOutputSetTables();
  const inputEmployeeColumn = inputColumnsByKey.get("employeenumber")!;
  const outputEmployeeColumn = columnsByKey.get("employeenumber")!;
  const availableEmployeeNumbers = new Set([
    ...inputTable.rows.map((row) =>
      tableFieldText(row[inputEmployeeColumn.field]),
    ),
    ...outputTable.rows.map((row) =>
      tableFieldText(row[outputEmployeeColumn.field]),
    ),
  ].filter(Boolean));
  const effectiveAssignments = new Map(
    readTransferEmployeeAssignments().map(({ Employee_Number, TransferGroupID }) =>
      [Employee_Number, TransferGroupID],
    ),
  );
  const employeeNumbersWithNewAssignments = assignments
    .filter((assignment) =>
      assignment.TransferGroupID &&
      effectiveAssignments.get(String(assignment.Employee_Number)) !==
        assignment.TransferGroupID,
    )
    .map((assignment) => String(assignment.Employee_Number));
  const eligibleEmployeeNumbers = employeeNumbersWithNewAssignments.length
    ? readTransferEligibleEmployeeNumbers()
    : new Set<string>();
  for (const assignment of assignments) {
    const employeeNumber = String(assignment.Employee_Number);
    if (!availableEmployeeNumbers.has(employeeNumber)) {
      throw new Error(`Employee ${employeeNumber} has no employee management row.`);
    }
    const groupId = String(assignment.TransferGroupID);
    if (groupId) {
      if (
        effectiveAssignments.get(employeeNumber) !== groupId &&
        !eligibleEmployeeNumbers.has(employeeNumber)
      ) {
        throw new Error(
          `Employee ${employeeNumber} must be Arrived and have an eligible SAWP Work Program before assignment.`,
        );
      }
      effectiveAssignments.set(employeeNumber, groupId);
    } else {
      effectiveAssignments.delete(employeeNumber);
    }
  }
  for (const [employeeNumber, groupId] of effectiveAssignments) {
    const group = groupsById.get(groupId);
    if (!group) {
      throw new Error(
        `Employee ${employeeNumber} references unknown TransferGroupID ${groupId}.`,
      );
    }
    const count = (assignedSlotsByGroup.get(groupId) ?? 0) + 1;
    assignedSlotsByGroup.set(groupId, count);
    if (count > Number(group.Slots)) {
      throw new Error(`Transfer group ${groupId} has more assignments than Slots allow.`);
    }
  }
  return { groups, assignments };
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
  const joinSummaries = [];
  const anonymousNewHiresByWorksite = new Map<string, number>();

  for (const rawRequest of requests) {
    const request = rawRequest ?? {};
    const employeeNumber = String(request.Employee_Number ?? "").trim();
    if (request.__join === true) {
      joinSummaries.push(
        `<li>Anonymous #${escapeHtml(request.Anonymous_Employee_Number)} joined into <strong>Employee #${escapeHtml(employeeNumber)}</strong></li>`,
      );
      continue;
    }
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
      const rate = String(request.Rate ?? "").trim();
      if (rate && !/^[+-]?(?:0+\.?0*|\.0+)(?:e[+-]?\d+)?$/i.test(rate)) {
        details.push(`Rate: ${rate}`);
      }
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
  const joinSection = joinSummaries.length
    ? `<h4>Record joins</h4><ul>${joinSummaries.join("")}</ul>`
    : "";
  const specificNewHireSection = specificNewHireSummaries.length
    ? `<h4>Specific New Worker Requests</h4><ul>${specificNewHireSummaries.join("")}</ul>`
    : "";
  const anonymousNewHireSection = anonymousNewHireSummaries.length
    ? `<h4>Unspecified New Worker Requests</h4><ul>${anonymousNewHireSummaries.join("")}</ul>`
    : "";
  return `<h3>Review pending changes</h3><p>${employeeSummaries.length} employee request(s), ${newHireCount} new hire(s), and ${approvalSummaries.length} approval decision(s) are pending submission. Verify these details before submitting the form.</p>${employeeSection}${approvalSection}${joinSection}${specificNewHireSection}${anonymousNewHireSection}`;
}

async function writeSaveSummary(content: string) {
  await LFForm.changeFieldSettings(SAVE_SUMMARY_FIELD, { content });
}

function assertLfFormSuccess(response: unknown, operation: string) {
  if (
    response &&
    typeof response === "object" &&
    "success" in response &&
    response.success === true
  ) {
    return;
  }
  const error =
    response && typeof response === "object" && "error" in response
      ? String(response.error ?? "")
      : "";
  throw new Error(
    error
      ? `LFForm ${operation} failed: ${error}`
      : `LFForm ${operation} returned an invalid response.`,
  );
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
    const response = await LFForm.setFieldValues(
      { fieldId, index },
      value as Parameters<typeof LFForm.setFieldValues>[1],
    );
    assertLfFormSuccess(response, `setFieldValues(${fieldName})`);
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
  changes?: Record<string, {
    requests?: unknown;
    groups?: unknown;
    assignments?: unknown;
  }>;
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
      if (name === "transfers") {
        if (component.requests.length > 0) {
          throw new Error('Save component "transfers" must have an empty requests array.');
        }
        changes[name] = {
          requests: [],
          ...normalizeTransferChanges(component),
        };
        continue;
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

function requestOutputValue(request: BridgeRow, key: string) {
  const aliases: Record<string, string[]> = {
    employeenumber: ["Employee_Number", "EmployeeNumber"],
    requeststatus: ["Request_Status", "RequestStatus", "Status"],
    requester: ["Requester"],
    referrer: ["Referrer"],
    requestedworkprogram: [
      "Requested_WorkProgram",
      "Requested_WorkProgra",
      "WorkProgram",
      "Workprogram",
    ],
    farm: ["Farm", "Worksite"],
    role: ["Role"],
    rate: ["Rate"],
    requestedarrival: ["Requested_Arrival", "Preferred_Arrival_By"],
    firstname: ["First_Name", "FirstName"],
    lastname: ["Last_Name", "LastName"],
    phonenumber: ["Phone_Number", "PhoneNumber"],
    email: ["Email"],
    flightnumber: ["Flight_Number"],
    flightcarrier: ["Flight_Carrier"],
    flightorigin: ["Flight_Origin"],
    flightdestination: ["Flight_Destination"],
    flightdate: ["Flight_DateTime", "Flight_Date"],
    transfergroupid: ["TransferGroupID", "Transfer_Group_ID"],
    gender: ["Gender"],
  };
  for (const field of aliases[key] ?? []) {
    if (Object.hasOwn(request, field)) {
      let value = request[field];
      if (
        key === "flightdate" &&
        field === "Flight_Date" &&
        Object.hasOwn(request, "Flight_Time")
      ) {
        value = { dateStr: value, timeStr: request.Flight_Time };
      }
      return { present: true, value };
    }
  }
  return { present: false, value: undefined };
}

function outputDateTime(value: unknown) {
  if (value == null || value === "") return "";
  const source = value && typeof value === "object" ? value as BridgeRow : null;
  const rawDate = source ? source.dateStr : value;
  const rawTime = source?.timeStr;
  const text = String(rawDate ?? "").trim();
  if (!text && !String(rawTime ?? "").trim()) return "";
  if (!text) {
    throw new Error("DateTime output requires a date when a time is provided.");
  }
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?/.exec(text);
  const dateStr = (match?.[1] ?? text).split("T")[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new Error(`Invalid DateTime output date: ${dateStr}.`);
  }
  const parsedDate = new Date(`${dateStr}T00:00:00.000Z`);
  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== dateStr
  ) {
    throw new Error(`Invalid DateTime output date: ${dateStr}.`);
  }
  if (source) {
    return {
      dateStr,
      timeStr: String(rawTime ?? ""),
    };
  }
  if (!match) return { dateStr, timeStr: "" };
  const hour = Number(match[2].slice(0, 2));
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  return {
    dateStr,
    timeStr: `${String(hour12).padStart(2, "0")}:${match[2].slice(3)}:${match[3] ?? "00"} ${suffix}`,
  };
}

function allocateTempEmployeeNumbers(
  outputRows: BridgeRow[],
  count: number,
  employeeColumn: TableColumn,
) {
  const existingNumbers = new Set<string>();
  let nextNumber = 1;
  for (const row of outputRows) {
    const value = tableFieldText(row[employeeColumn.field]);
    if (!value) continue;
    existingNumbers.add(value);
    const match = /^T(\d+)$/.exec(value);
    if (!match) continue;
    const number = Number(match[1]);
    if (Number.isSafeInteger(number)) nextNumber = Math.max(nextNumber, number + 1);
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

async function upsertOutputSets(
  requests: BridgeRow[],
  options: { newWorkers?: boolean; trackForRemoval?: boolean; employeeRequests?: boolean } = {},
) {
  if (requests.length === 0) return 0;

  const { inputTable, outputTable, inputColumnsByKey, columnsByKey } =
    readOutputSetTables(true);
  const employeeColumn = columnsByKey.get("employeenumber")!;
  const existingIndexByEmployee = new Map<string, number>();
  for (let index = 0; index < outputTable.rows.length; index++) {
    const employeeNumber = tableFieldText(
      outputTable.rows[index][employeeColumn.field],
    );
    if (!employeeNumber) continue;
    if (existingIndexByEmployee.has(employeeNumber)) {
      throw new Error(
        `Output set (211) already contains duplicate Employee_Number ${employeeNumber}.`,
      );
    }
    existingIndexByEmployee.set(employeeNumber, index);
  }

  const employeeNumbers = requests.map((request) =>
    String(request.Employee_Number ?? "").trim(),
  );
  if (employeeNumbers.some((value) => !value)) {
    throw new Error("Every output set requires an Employee_Number.");
  }
  if (new Set(employeeNumbers).size !== employeeNumbers.length) {
    throw new Error("An output save cannot contain duplicate Employee_Number values.");
  }

  const newWorkerRequests = options.newWorkers ? requests : [];
  const newWorkerIds: string[] = [];
  for (const request of newWorkerRequests) {
    const localId = String(request.Employee_Number ?? "").trim();
    if (!Number.isFinite(Number(localId)) || Number(localId) >= 0) {
      throw new Error("New worker output rows require a negative local Employee_Number.");
    }
    const mappedId = additionalWorkerOutputRowIndices.get(localId)?.outputEmployeeNumber;
    newWorkerIds.push(mappedId ?? "");
  }
  const idsToAllocate = newWorkerIds.filter((value) => !value).length;
  const allocatedIds = allocateTempEmployeeNumbers(
    outputTable.rows,
    idsToAllocate,
    employeeColumn,
  );
  let allocationIndex = 0;
  const targetEmployeeNumbers = employeeNumbers.map((employeeNumber, index) => {
    if (!options.newWorkers) return employeeNumber;
    const mappedId = newWorkerIds[index];
    return mappedId || allocatedIds[allocationIndex++];
  });

  const pendingInputRows = new Map<string, BridgeRow>();
  for (const row of inputTable.rows) {
    const employeeNumber = tableFieldText(
      row[inputColumnsByKey.get("employeenumber")!.field],
    );
    if (employeeNumber) {
      if (pendingInputRows.has(employeeNumber)) {
        throw new Error(`Input set (190) contains duplicate Employee_Number ${employeeNumber}.`);
      }
      pendingInputRows.set(employeeNumber, row);
    }
  }

  const existingRowsByRequest = requests.map((_, index) =>
    existingIndexByEmployee.get(targetEmployeeNumbers[index]),
  );
  const newRowOffsets: number[] = [];
  const writeTasks: Array<{
    fieldName: string;
    fieldId: number;
    index: number;
    value: unknown;
    previousValue: unknown;
    isNew: boolean;
    clearing: boolean;
  }> = [];
  for (let requestIndex = 0; requestIndex < requests.length; requestIndex++) {
    const request = requests[requestIndex]!;
    const targetEmployeeNumber = targetEmployeeNumbers[requestIndex]!;
    const existingIndex = existingRowsByRequest[requestIndex];
    const isNew = existingIndex === undefined;
    const rowIndex = existingIndex ?? (
      outputTable.rows.length + newRowOffsets.length
    );
    if (isNew) {
      newRowOffsets.push(requestIndex);
    }

    const inputEmployeeNumber = employeeNumbers[requestIndex];
    const inputRow = pendingInputRows.get(inputEmployeeNumber);
    for (const [key, column] of columnsByKey) {
      const existingValue = isNew
        ? ""
        : outputTable.rows[rowIndex][column.field] ?? "";
      const preserveEmployeeField = options.employeeRequests &&
        Number(inputEmployeeNumber) >= 0 &&
        ["requestedworkprogram", "firstname", "lastname", "referrer", "phonenumber", "email", "gender"].includes(key);
      const requestFieldValue = key === "employeenumber"
        ? { present: true, value: targetEmployeeNumber }
        : preserveEmployeeField
          ? { present: false, value: undefined }
        : requestOutputValue(request, key);
      let fieldValue = requestFieldValue;
      if (key === "employeenumber") {
        fieldValue = { present: true, value: targetEmployeeNumber };
      } else if (!fieldValue.present && isNew && inputRow) {
        const inputColumn = inputColumnsByKey.get(key);
        if (inputColumn) {
          fieldValue = {
            present: true,
            value: inputRow[inputColumn.field],
          };
        }
      }
      if (
        key === "requester" &&
        isNew &&
        !requestFieldValue.present &&
        !tableFieldText(fieldValue.value)
      ) {
        fieldValue = {
          present: true,
          value: readUserName(),
        };
      }
      if (!fieldValue.present) continue;
      let value: unknown;
      let clearing = false;
      if (key === "requestedarrival" || key === "flightdate") {
        value = outputDateTime(fieldValue.value);
      } else if (key === "rate") {
        const rateText = String(fieldValue.value ?? "").trim();
        if (!rateText) {
          if (isNew || isBlankTableValue(existingValue)) continue;
          value = "";
          clearing = true;
        } else {
          const numericRate = Number(rateText);
          validateOptionalRate(rateText, "Output Rate");
          value = numericRate;
        }
      } else {
        value = fieldValue.value == null ? "" : String(fieldValue.value);
        if (
          !isNew &&
          ["flightnumber", "flightcarrier", "flightorigin", "flightdestination"].includes(key) &&
          value === "" &&
          !isBlankTableValue(existingValue)
        ) {
          clearing = true;
        }
      }
      if (key === "flightdate" && value === "") {
        if (!requestFieldValue.present && (isNew || isBlankTableValue(existingValue))) continue;
        value = BLANK_DATE_TIME;
        clearing = true;
      } else if (key === "requestedarrival" && value === "") {
        if (isNew || isBlankTableValue(existingValue)) continue;
        value = { dateStr: "", timeStr: "" };
        clearing = true;
      }
      if (
        !isNew &&
        JSON.stringify(existingValue) === JSON.stringify(value)
      ) {
        continue;
      }
      writeTasks.push({
        fieldName: key,
        fieldId: column.fieldId!,
        index: rowIndex,
        value,
        previousValue: existingValue,
        isNew,
        clearing,
      });
    }
  }

  if (newRowOffsets.length) {
    const response = await LFForm.addSet(
      { fieldId: OUTPUT_SET_ROOT },
      newRowOffsets.length,
    );
    assertLfFormSuccess(response, "addSet");
  }

  const writeResults = await Promise.allSettled(
    writeTasks.map(({ fieldName, fieldId, index, value }) =>
      setOutputFieldValue(fieldName, fieldId, index, value),
    ),
  );
  const failedWrite = writeResults.find(
    (result) => result.status === "rejected",
  );
  let failure: unknown = failedWrite
    ? failedWrite.reason ?? new Error("Laserfiche output write failed.")
    : undefined;
  if (!failure && writeTasks.some((task) => task.clearing)) {
    try {
      const currentOutput = readOutputSetTables(true).outputTable;
      for (const task of writeTasks.filter((candidate) => candidate.clearing)) {
        const field = currentOutput.columns.find((column) => column.fieldId === task.fieldId);
        const value = field && currentOutput.rows[task.index]?.[field.field];
        const cleared = task.fieldName === "flightdate"
          ? isBlankDateTimePlaceholder(value)
          : task.fieldName === "rate"
          ? isBlankTableValue(value)
          : value && typeof value === "object"
            ? !String((value as BridgeRow).dateStr ?? "").trim() &&
              !String((value as BridgeRow).timeStr ?? "").trim()
            : isBlankTableValue(value);
        if (!field || !cleared) {
          throw new Error(`Laserfiche did not clear output field ${task.fieldName}.`);
        }
      }
    } catch (error) {
      failure = error;
    }
  }
  if (failure) {
    const rollbackResults = await Promise.allSettled(
      writeTasks
        .filter((task) => !task.isNew)
        .map((task) =>
          setOutputFieldValue(
            `${task.fieldName}Rollback`,
            task.fieldId,
            task.index,
            task.previousValue,
          ),
        ),
    );
    const rollbackFailures: Array<{ index: unknown; error: unknown }> =
      rollbackResults.flatMap((result, index) =>
      result.status === "rejected"
        ? [{ index, error: result.reason }]
        : [],
    );
    const addedIndices = newRowOffsets
      .map((_, index) => outputTable.rows.length + index)
      .sort((left, right) => right - left);
    if (addedIndices.length) {
      try {
        const response = await LFForm.deleteSet(
          { fieldId: OUTPUT_SET_ROOT },
          ...addedIndices,
        );
        assertLfFormSuccess(response, "deleteSet rollback");
      } catch (error) {
        rollbackFailures.push({ index: addedIndices.join(","), error });
      }
    }
    if (rollbackFailures.length) {
      console.error("[LF bridge] failed to roll back output-set writes", {
        rowCount: newRowOffsets.length,
        rollbackFailures,
      });
      throw new AggregateError(
        [failure, ...rollbackFailures.map(({ error }) => error)],
        "Output writes failed and incomplete changes could not be fully rolled back.",
      );
    }
    throw failure;
  }

  if (options.newWorkers && options.trackForRemoval !== false) {
    for (let index = 0; index < requests.length; index++) {
      const localId = employeeNumbers[index]!;
      const outputEmployeeNumber = targetEmployeeNumbers[index]!;
      const rowIndex = existingRowsByRequest[index] ??
        outputTable.rows.length + newRowOffsets.indexOf(index);
      if (rowIndex === undefined || rowIndex < 0) {
        throw new Error(`Could not map temporary worker ${localId} to its output set.`);
      }
      additionalWorkerOutputRowIndices.set(localId, {
        index: rowIndex,
        outputEmployeeNumber,
      });
    }
  }
  return requests.length;
}

async function appendEmployeeRequestsToOutputTable(requests: BridgeRow[]) {
  return upsertOutputSets(requests, { employeeRequests: true });
}

async function appendAdditionalWorkerRequestsToOutputTable(
  requests: BridgeRow[],
  trackForRemoval = true,
) {
  return upsertOutputSets(requests, {
    newWorkers: true,
    trackForRemoval,
  });
}

function transferGroupValueText(value: unknown): string {
  if (value && typeof value === "object") {
    const source = value as BridgeRow;
    return String(source.dateStr ?? source.data ?? source.value ?? "").trim();
  }
  return String(value ?? "").trim();
}

function transferGroupRecordsMatch(left: BridgeRow, right: BridgeRow) {
  return TRANSFER_GROUP_COLUMNS.every((key) => {
    const field = {
      transfergroupid: "TransferGroupID",
      transfertype: "TransferType",
      business: "Business",
      slots: "Slots",
      startdate: "StartDate",
      enddate: "EndDate",
    }[key];
    if (key === "slots") {
      return Number(left[field]) === Number(right[field]);
    }
    return transferGroupValueText(left[field]) === transferGroupValueText(right[field]);
  });
}

async function writeTransferGroupsToOutputTable(groups: BridgeRow[]) {
  const {
    inputTable,
    outputTable,
    inputColumnsByKey,
    outputColumnsByKey,
  } = readTransferGroupTables();
  const inputGroups = new Map<string, BridgeRow>();
  const outputGroups = new Map<string, { row: BridgeRow; index: number }>();
  inputTable.rows.forEach((row) => {
    const group = transferGroupFromRow(row, inputColumnsByKey);
    const id = transferGroupValueText(group.TransferGroupID);
    if (!id) return;
    if (inputGroups.has(id)) {
      throw new Error(`Transfer_Groups (234) contains duplicate TransferGroupID ${id}.`);
    }
    inputGroups.set(id, group);
  });
  outputTable.rows.forEach((row, index) => {
    const group = transferGroupFromRow(row, outputColumnsByKey);
    const id = transferGroupValueText(group.TransferGroupID);
    if (!id) return;
    if (outputGroups.has(id)) {
      throw new Error(
        `Transfer_Groups_Output (241) contains duplicate TransferGroupID ${id}.`,
      );
    }
    outputGroups.set(id, { row: group, index });
  });

  const desiredGroups = new Map(
    groups.map((group) => [
      transferGroupValueText(group.TransferGroupID),
      group,
    ]),
  );
  const ids = new Set([...inputGroups.keys(), ...outputGroups.keys()]);
  const rowsToWrite = new Map<string, BridgeRow>();
  for (const [id, group] of desiredGroups) {
    const inputGroup = inputGroups.get(id);
    const outputGroup = outputGroups.get(id)?.row;
    if (
      outputGroup
        ? !transferGroupRecordsMatch(outputGroup, group)
        : !inputGroup || !transferGroupRecordsMatch(inputGroup, group)
    ) {
      rowsToWrite.set(id, group);
    }
  }
  for (const id of ids) {
    if (desiredGroups.has(id)) continue;
    const outputGroup = outputGroups.get(id)?.row;
    if (transferGroupValueText(outputGroup?.TransferType) === DELETED_TRANSFER_TYPE) {
      continue;
    }
    rowsToWrite.set(id, {
      TransferGroupID: id,
      TransferType: DELETED_TRANSFER_TYPE,
      Business: "",
      Slots: "",
      StartDate: "",
      EndDate: "",
    });
  }
  if (rowsToWrite.size === 0) return 0;

  const newRows = [...rowsToWrite].filter(([id]) => !outputGroups.has(id));
  if (newRows.length) {
    const response = await LFForm.addSet(
      { fieldId: TRANSFER_GROUPS_OUTPUT_ROOT },
      newRows.length,
    );
    assertLfFormSuccess(response, "addSet(Transfer_Groups_Output)");
  }

  const writeTasks: Array<{
    fieldName: string;
    fieldId: number;
    index: number;
    value: unknown;
    previousValue: unknown;
    isNew: boolean;
  }> = [];
  let newRowIndex = 0;
  for (const [id, group] of rowsToWrite) {
    const existing = outputGroups.get(id);
    const index = existing?.index ?? outputTable.rows.length + newRowIndex++;
    const values: Record<string, unknown> = {
      transfergroupid: group.TransferGroupID,
      transfertype: group.TransferType,
      business: group.Business,
      slots: group.Slots,
      startdate: group.StartDate,
      enddate: group.EndDate,
    };
    const keysToWrite = group.TransferType === DELETED_TRANSFER_TYPE
      ? ["transfergroupid", "transfertype"] as const
      : TRANSFER_GROUP_COLUMNS;
    for (const key of keysToWrite) {
      const column = outputColumnsByKey.get(key)!;
      const metadata = outputTable.columnMetadata.find(
        ({ label }) => outputLabelKey(label) === key,
      );
      const componentType = metadata?.componentType
        .replace(/[^a-z0-9]/gi, "")
        .toLowerCase();
      const value = key === "slots" &&
          componentType === "number"
        ? Number(values[key])
        : (key === "startdate" || key === "enddate") &&
            componentType === "datetime" &&
            String(values[key] ?? "")
          ? { dateStr: String(values[key]) }
        : String(values[key] ?? "");
      const previousValue = existing?.row[column.field] ?? "";
      if (
        existing &&
        transferGroupValueText(previousValue) === transferGroupValueText(value)
      ) {
        continue;
      }
      writeTasks.push({
        fieldName: `transferGroups.${key}`,
        fieldId: column.fieldId!,
        index,
        value,
        previousValue,
        isNew: !existing,
      });
    }
  }

  const writeResults = await Promise.allSettled(
    writeTasks.map(({ fieldName, fieldId, index, value }) =>
      setOutputFieldValue(fieldName, fieldId, index, value),
    ),
  );
  const failedWrite = writeResults.find((result) => result.status === "rejected");
  if (failedWrite?.status === "rejected") {
    const rollbackResults = await Promise.allSettled(
      writeTasks
        .filter((task) => !task.isNew)
        .map((task) =>
          setOutputFieldValue(
            `${task.fieldName}Rollback`,
            task.fieldId,
            task.index,
            task.previousValue,
          ),
        ),
    );
    const rollbackFailures: Array<{ index: unknown; error: unknown }> =
      rollbackResults.flatMap((result, index) =>
      result.status === "rejected"
        ? [{ index, error: result.reason }]
        : [],
      );
    const addedIndices = newRows.map((_, index) =>
      outputTable.rows.length + index,
    ).sort((left, right) => right - left);
    if (addedIndices.length) {
      try {
        const response = await LFForm.deleteSet(
          { fieldId: TRANSFER_GROUPS_OUTPUT_ROOT },
          ...addedIndices,
        );
        assertLfFormSuccess(response, "deleteSet(Transfer_Groups_Output rollback)");
      } catch (error) {
        rollbackFailures.push({ index: addedIndices.join(","), error });
      }
    }
    if (rollbackFailures.length) {
      throw new AggregateError(
        [failedWrite.reason, ...rollbackFailures.map(({ error }) => error)],
        "Transfer group writes failed and could not be fully rolled back.",
      );
    }
    throw failedWrite.reason;
  }
  return rowsToWrite.size;
}

async function writeApprovalDecisionsToOutputTable(requests: BridgeRow[]) {
  if (requests.length === 0) return 0;

  const { inputTable, outputTable, inputColumnsByKey, columnsByKey } = readOutputSetTables();
  const employeeNumberColumn = inputColumnsByKey.get("employeenumber")!;
  const requestStatusColumn = inputColumnsByKey.get("requeststatus")!;
  const inputRowsByEmployee = new Map<string, BridgeRow>();
  for (const row of inputTable.rows) {
    const employeeNumber = tableFieldText(row[employeeNumberColumn.field]);
    if (employeeNumber) inputRowsByEmployee.set(employeeNumber, row);
  }
  const outputRowsByEmployee = new Map<string, BridgeRow>();
  for (const row of outputTable.rows) {
    const employeeNumber = tableFieldText(row[columnsByKey.get("employeenumber")!.field]);
    if (employeeNumber) outputRowsByEmployee.set(employeeNumber, row);
  }

  const decisions = requests.map((request, index) => {
    const employeeNumber = String(request.Employee_Number ?? "").trim();
    const sourceRow = inputRowsByEmployee.get(employeeNumber);
    if (!sourceRow) {
      throw new Error(
        `Approval decision ${index + 1} has no matching input row for Employee_Number ${employeeNumber}.`,
      );
    }
    return {
      ...sourceRow,
      ...outputRowsByEmployee.get(employeeNumber),
      [requestStatusColumn.field]: request.Status,
      ...(Object.hasOwn(request, "Rate")
        ? { [inputColumnsByKey.get("rate")!.field]: request.Rate }
        : {}),
    };
  });
  return upsertOutputSets(decisions);
}

async function writeJoinsToOutputTable(requests: BridgeRow[]) {
  const employeeNumbers = requests.flatMap((request) => [
    String(request.Employee_Number),
    String(request.Anonymous_Employee_Number),
  ]);
  if (new Set(employeeNumbers).size !== employeeNumbers.length) {
    throw new Error("A record can appear in only one join per save.");
  }

  const { inputTable, outputTable, inputColumnsByKey, columnsByKey } =
    readOutputSetTables(true);
  const workProgramsByEmployee = readEmployeeWorkprogramsByEmployee();
  const sourceRowFor = (employeeNumber: string) => {
    const outputRow = outputTable.rows.find(
      (row) =>
        tableFieldText(row[columnsByKey.get("employeenumber")!.field]) ===
        employeeNumber,
    );
    const inputRow = inputTable.rows.find(
      (row) =>
        tableFieldText(row[inputColumnsByKey.get("employeenumber")!.field]) ===
        employeeNumber,
    );
    const source = outputRow
      ? { row: outputRow, columns: columnsByKey }
      : inputRow ? { row: inputRow, columns: inputColumnsByKey } : null;
    const workProgram = workProgramsByEmployee.get(employeeNumber);
    if (
      Number(employeeNumber) >= 0 && workProgram &&
      (!source || isBlankTableValue(
        source.row[source.columns.get("requestedworkprogram")!.field],
      ))
    ) {
      const columns = source?.columns ?? inputColumnsByKey;
      return {
        row: {
          ...source?.row,
          [columns.get("employeenumber")!.field]: employeeNumber,
          [columns.get("requestedworkprogram")!.field]: workProgram,
        },
        columns,
      };
    }
    return source;
  };

  const upserts: BridgeRow[] = [];
  for (const request of requests) {
    const employeeNumber = String(request.Employee_Number);
    const anonymousNumber = String(request.Anonymous_Employee_Number);
    const employee = sourceRowFor(employeeNumber);
    const anonymous = sourceRowFor(anonymousNumber);
    if (!anonymous) {
      throw new Error(
        `Anonymous record ${anonymousNumber} was not found in the employee management set.`,
      );
    }
    const anonymousStatus = tableFieldText(
      anonymous.row[anonymous.columns.get("requeststatus")!.field],
    );
    if (anonymousStatus === JOIN_REQUEST_STATUS) {
      throw new Error(`Anonymous record ${anonymousNumber} is already joined.`);
    }

    const merged: BridgeRow = {
      Employee_Number: employeeNumber,
      Request_Status: JOIN_REQUEST_STATUS,
    };
    for (const [key, requestField] of Object.entries(JOIN_MERGE_FIELDS)) {
      if (key === "requestedworkprogram") {
        merged[requestField] = employee
          ? tableFieldText(employee.row[employee.columns.get(key)!.field])
          : "";
        continue;
      }
      const source = (
        request.Merge_Field_Sources as BridgeRow | undefined
      )?.[requestField] ?? "anonymous";
      const sourceRows = source === "employee"
        ? [employee, anonymous]
        : [anonymous, employee];
      const selected = sourceRows.find((candidate) => {
        if (!candidate) return false;
        const candidateValue = candidate.row[candidate.columns.get(key)!.field];
        return !isBlankTableValue(candidateValue) &&
          !isBlankDateTimePlaceholder(candidateValue);
      });
      if (!selected) continue;
      const value = selected.row[selected.columns.get(key)!.field];
      if (isBlankTableValue(value) || isBlankDateTimePlaceholder(value)) continue;
      merged[requestField] =
        key === "requestedarrival" || key === "flightdate"
          ? value
          : tableFieldText(value);
    }
    upserts.push(merged, {
      Employee_Number: anonymousNumber,
      Request_Status: JOIN_REQUEST_STATUS,
    });
  }
  await upsertOutputSets(upserts);
  return requests.length;
}

async function writeSaveComponents(changes: SaveChanges, operation: SaveOperation) {
  const componentResults: Record<string, number> = {};
  const discardedComponents: string[] = [];
  for (const [component, data] of Object.entries(changes)) {
    if (operation.completedComponents.has(component)) {
      componentResults[component] =
        operation.completedComponents.get(component)!;
      continue;
    }

    if (component === "join") {
      const rowsSaved = await writeJoinsToOutputTable(data.requests);
      operation.completedComponents.set(component, rowsSaved);
      componentResults[component] = rowsSaved;
      pendingReviewRequests = pendingReviewRequests.concat(
        data.requests.map((request) => ({ ...request, __join: true })),
      );
      console.info("[LF bridge] record joins saved to the form", { rowsSaved });
      continue;
    }

    if (component === "transfers") {
      const groupsKey = "transfers:groups";
      const assignmentsKey = "transfers:assignments";
      if (!operation.completedComponents.has(groupsKey)) {
        operation.completedComponents.set(
          groupsKey,
          await writeTransferGroupsToOutputTable(data.groups ?? []),
        );
      }
      if (!operation.completedComponents.has(assignmentsKey)) {
        operation.completedComponents.set(
          assignmentsKey,
          await upsertOutputSets(data.assignments ?? []),
        );
      }
      const rowsSaved =
        operation.completedComponents.get(groupsKey)! +
        operation.completedComponents.get(assignmentsKey)!;
      operation.completedComponents.set(component, rowsSaved);
      componentResults[component] = rowsSaved;
      console.info("[LF bridge] transfer groups and employee links saved", {
        groupsWritten: operation.completedComponents.get(groupsKey),
        employeeLinksWritten: operation.completedComponents.get(assignmentsKey),
      });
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
      const employeeRowsKey = "employeeRequests:employees";
      const pendingRowsKey = "employeeRequests:pendingWorkers";
      if (!operation.completedComponents.has(employeeRowsKey)) {
        operation.completedComponents.set(
          employeeRowsKey,
          await appendEmployeeRequestsToOutputTable(employeeRequests),
        );
      }
      if (!operation.completedComponents.has(pendingRowsKey)) {
        operation.completedComponents.set(
          pendingRowsKey,
          await appendEmployeeRequestsToOutputTable(pendingRequests),
        );
      }
      const rowsSaved =
        operation.completedComponents.get(employeeRowsKey)! +
        operation.completedComponents.get(pendingRowsKey)!;
      operation.completedComponents.set(component, rowsSaved);
      componentResults[component] = rowsSaved;
      pendingReviewRequests = pendingReviewRequests.concat(data.requests);
      console.info("[LF bridge] save component written to the form", {
        component,
        rowsSaved,
        employeeRows: employeeRequests.length,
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
  if (requestedNumbers.length === 0) return 0;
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
  const table = readAdditionalWorkerOutputTable();
  const employeeColumn = readOutputSetTables().columnsByKey.get("employeenumber")!;
  const rowIndexByOutputNumber = new Map<string, number>();
  table.rows.forEach((row, index) => {
    const employeeNumber = tableFieldText(row[employeeColumn.field]);
    if (employeeNumber) rowIndexByOutputNumber.set(employeeNumber, index);
  });
  const missingNumbers = requestedNumbers.filter(
    (value) => {
      const mapping = additionalWorkerOutputRowIndices.get(value);
      return !mapping || !rowIndexByOutputNumber.has(mapping.outputEmployeeNumber);
    },
  );
  if (missingNumbers.length) {
    throw new Error(
      `Could not find saved worker row(s): ${missingNumbers.join(", ")}.`,
    );
  }

  const indicesToDelete = requestedNumbers
    .map((value) =>
      rowIndexByOutputNumber.get(
        additionalWorkerOutputRowIndices.get(value)!.outputEmployeeNumber,
      )!,
    )
    .sort((left, right) => right - left);
  const response = await LFForm.deleteSet(
    { fieldId: OUTPUT_SET_ROOT },
    ...indicesToDelete,
  );
  assertLfFormSuccess(response, "deleteSet");

  for (const [employeeNumber, mapping] of additionalWorkerOutputRowIndices) {
    if (requestedSet.has(employeeNumber)) {
      additionalWorkerOutputRowIndices.delete(employeeNumber);
      continue;
    }
    const deletedBeforeRow = indicesToDelete.filter(
      (deletedIndex) => deletedIndex < mapping.index,
    ).length;
    if (deletedBeforeRow > 0) {
      additionalWorkerOutputRowIndices.set(
        employeeNumber,
        {
          ...mapping,
          index: mapping.index - deletedBeforeRow,
        },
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
  const hasSavedTransfers = (componentResults.transfers ?? 0) > 0;

  if (
    (role === "Manager" || role === "SeniorManager") &&
    hasSavedExistingEmployeeRows
  ) {
    updates[requestActionSection(role)] = true;
  }
  if (role === "SeniorManager" && hasSavedApprovalDecisions) {
    updates.Approval = true;
  }
  if (role === "HR" && hasSavedTransfers) {
    updates.Transfer = true;
  }
  if (role === "HR" && (componentResults.join ?? 0) > 0) {
    updates.Join = true;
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

    const hasPersistableChanges = Object.entries(
      normalizedSave?.changes ?? {},
    ).some(([component, data]) =>
      component === "transfers" || data.requests.length > 0,
    );
    if (normalizedSave && saveOperation && !hasPersistableChanges) {
      const { components, discardedComponents } = await writeSaveComponents(
        normalizedSave.changes,
        saveOperation,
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
        : "<p>Saving changes to the Laserfiche form. Please wait...</p>",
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
    console.error("[LF bridge] could not save form changes", error);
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

for (const [name, component] of Object.entries(DATA_COMPONENTS)) {
  if (!("table" in component)) continue;
  const table = toTabulatorData(
    LFForm.getFieldValues({ fieldId: component.table }),
    name,
  );
  const trigger = table.columnMetadata.at(-1);
  if (!trigger?.fieldId) {
    throw new Error(`Cannot discover the final field for ${name} (root ${component.table}).`);
  }
  LFForm.onFieldChange(
    () => {
      markDataComponentReceived(name as ComponentName);
      sendDataToTabulator();
    },
    { fieldId: trigger.fieldId },
  );
}

LFForm.onLookupDone(() => {
  setTimeout(() => {
    if (!receivedDataComponents.has("managementInput")) {
      markDataComponentReceived("managementInput");
      sendDataToTabulator();
    }
  }, 5000);
}, { lookupRuleId: 1 });

LFForm.onFieldChange(
  () => {
    markDataComponentReceived("role");
    sendDataToTabulator();
  },
  { fieldId: FIELD_IDS.request.role },
);
