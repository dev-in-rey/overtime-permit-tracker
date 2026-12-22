"use strict";

const STORAGE_KEY = "overtime-permit-tracker.v1";
const EMPLOYEE_ROW_BATCH = 50;
const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
});
const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const numberFormat = new Intl.NumberFormat("en-US");
const employeeFields = ["name", "project", "sd"];

const form = document.querySelector("#entry-form");
const dateInput = form.elements.namedItem("date");
const employeeCountInput = form.elements.namedItem("employeeCount");
const projectCountInput = form.elements.namedItem("projectCount");
const permitCountInput = form.elements.namedItem("permitCount");
const employeeContainer = document.querySelector("#employee-fields");
const employeeTemplate = document.querySelector("#employee-template");
const noPermitsPreview = document.querySelector("#no-permits-preview");
const employeeHint = document.querySelector("#employee-hint");
const employeeCountMessage = document.querySelector("#employee-count-message");
const showMoreEmployees = document.querySelector("#show-more-employees");
const saveButton = document.querySelector("#save-entry");
const cancelButton = document.querySelector("#cancel-edit");
const duplicateButton = document.querySelector("#edit-duplicate");
const entryHeading = document.querySelector("#entry-heading");
const entryBacklogNote = document.querySelector("#entry-backlog-note");
const entryMessage = document.querySelector("#entry-message");
const yearFilter = document.querySelector("#filter-year");
const monthFilter = document.querySelector("#filter-month");
const utilityFilterButtons = document.querySelectorAll("[data-utility-filter]");
const utilityFilterNote = document.querySelector("#utility-filter-note");
const resultCount = document.querySelector("#result-count");
const registerTable = document.querySelector("#register-table");
const registerRows = document.querySelector("#register-rows");
const emptyState = document.querySelector("#empty-state");
const exportButton = document.querySelector("#export-csv");
const exportMessage = document.querySelector("#export-message");
const storageStatus = document.querySelector("#storage-status");
const backupInput = document.querySelector("#backup-file");
const backupMessage = document.querySelector("#backup-message");
const entryFieldError = document.createElement("span");
entryFieldError.id = "entry-field-error";
entryFieldError.className = "field-error";
entryFieldError.setAttribute("role", "alert");

let records = [];
let importedBacklogs = new Set();
let editingDate = null;
let formChanged = false;
let hideUtilityNames = false;
let employeeRowLimit = EMPLOYEE_ROW_BATCH;
let invalidEntryField = null;
let storageReadable = true;
let lastStoredRegister = null;

function showMessage(element, message = "", problem = false) {
  element.hidden = !message;
  element.textContent = message;
  element.classList.toggle("is-problem", problem);
}

function localToday() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function isValidDate(date) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < "0001-01-01") return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function noPermits(record) {
  return record.employeeCount - record.permitCount;
}

function recordError(record) {
  if (!record || !isValidDate(record.date)) return "Enter a valid date.";
  if (![record.employeeCount, record.projectCount, record.permitCount].every(isCount)) {
    return "Enter a nonnegative whole number for each count.";
  }
  if (record.permitCount > record.employeeCount) return "Overtime permits cannot exceed employees entered.";
  if (!Array.isArray(record.employees)) return "Employee details must be a list.";
  for (const [index, employee] of record.employees.entries()) {
    if (!employee || !employeeFields.every(field => typeof employee[field] === "string" && !/[\r\n]/.test(employee[field]))) {
      return `Employee ${index + 1} must have single-line text fields.`;
    }
    if (!employee.name.trim()) return `Enter a name for employee ${index + 1}.`;
  }
  if (record.employees.length > noPermits(record)) {
    return `You can list up to ${numberFormat.format(noPermits(record))} employees without permits for this date.`;
  }
  return "";
}

function readRegister(text) {
  const backup = JSON.parse(text);
  if (![1, 2].includes(backup?.version) || !Array.isArray(backup.records)) {
    throw new Error("Choose a backup created by this tracker.");
  }
  const legacy = backup.version === 1;
  const imports = backup.importedBacklogs ?? [];
  if (!Array.isArray(imports) || imports.some(id => typeof id !== "string" || !id.trim())) {
    throw new Error("Invalid backlog history in the backup.");
  }
  const dates = new Set();
  const caseIds = new Set();
  const entries = backup.records.map(record => {
    const error = recordError(record);
    if (error) throw new Error(`Invalid record. ${error}`);
    const { date, employeeCount, projectCount, permitCount, employees, sourceNote } = record;
    if (dates.has(date)) throw new Error(`The backup contains more than one entry for ${date}.`);
    if (sourceNote !== undefined && typeof sourceNote !== "string") throw new Error(`Invalid backlog note for ${date}.`);
    dates.add(date);
    return {
      date, employeeCount, projectCount, permitCount,
      ...(sourceNote ? { sourceNote } : {}),
      employees: employees.map(({ name, project, sd, id, status, reason }, index) => {
        if (legacy) return {
          name: name.trim(), project: project.trim(), sd: sd.trim(),
          id: `legacy-${date}-${index}`, status: "pending", reason: ""
        };
        if (typeof id !== "string" || !id.trim() || caseIds.has(id)
            || typeof status !== "string" || !Object.hasOwn(REVIEW_STATUSES, status) || typeof reason !== "string") {
          throw new Error(`Invalid compliance case for ${date}.`);
        }
        caseIds.add(id);
        return { name: name.trim(), project: project.trim(), sd: sd.trim(), id, status, reason: reason.trim() };
      })
    };
  });
  return { records: entries, importedBacklogs: new Set(imports) };
}

function registerJson() {
  return JSON.stringify({ version: 2, records, importedBacklogs: [...importedBacklogs] }, null, 2);
}

function loadRegister() {
  try {
    const data = window.localStorage.getItem(STORAGE_KEY);
    if (data !== null) ({ records, importedBacklogs } = readRegister(data));
    lastStoredRegister = data;
    showMessage(storageStatus, data === null ? "Local browser storage" : "Saved in this browser");
  } catch {
    storageReadable = false;
    showMessage(storageStatus, "Saved data could not be read. Restore or download a backup.", true);
  }
}

function saveRegister(replacing = false) {
  try {
    if (storageReadable || replacing) {
      if (!replacing && window.localStorage.getItem(STORAGE_KEY) !== lastStoredRegister) {
        showMessage(storageStatus, "Saved data changed in another tab. Download a backup to keep this session’s changes.", true);
        return false;
      }
      const json = registerJson();
      window.localStorage.setItem(STORAGE_KEY, json);
      lastStoredRegister = json;
      storageReadable = true;
      showMessage(storageStatus, "Saved in this browser");
      return true;
    }
  } catch {
    // Keep the current records available for download if browser storage fails.
  }
  showMessage(storageStatus, "Changes are in this session only. Download a backup to keep them.", true);
  return false;
}

function addBundledBacklog() {
  if (!storageReadable || typeof OVERTIME_BACKLOG_2026 === "undefined") return;
  const { importId } = OVERTIME_BACKLOG_2026;
  if (importedBacklogs.has(importId)) return;

  let backlog;
  try {
    backlog = readRegister(JSON.stringify(OVERTIME_BACKLOG_2026)).records;
  } catch (error) {
    showMessage(backupMessage, `Backlog could not be added. ${error.message}`, true);
    return;
  }

  const dates = new Set(records.map(record => record.date));
  const caseIds = new Set(records.flatMap(record => record.employees.map(employee => employee.id)));
  const newEntries = backlog.filter(record => !dates.has(record.date)
    && record.employees.every(employee => !caseIds.has(employee.id)));
  records = [...records, ...newEntries];
  importedBacklogs.add(importId);

  const saved = saveRegister();
  const skipped = backlog.length - newEntries.length;
  const skippedMessage = skipped === 0 ? "" : ` Skipped ${skipped} ${skipped === 1 ? "entry" : "entries"} already in the register.`;
  const sessionMessage = saved ? "" : " Changes are in this session only. Download a backup to keep them.";
  showMessage(backupMessage, `Added ${newEntries.length} ${newEntries.length === 1 ? "entry" : "entries"} from the 2026 backlog.${skippedMessage}${sessionMessage}`, !saved);
}

function syncEmployeeRows() {
  const employeeCount = employeeCountInput.valueAsNumber;
  const permitCount = permitCountInput.valueAsNumber;
  const count = noPermits({ employeeCount, permitCount });
  const valid = isCount(employeeCount) && isCount(permitCount) && count >= 0;
  noPermitsPreview.value = valid ? numberFormat.format(count) : "—";
  showMoreEmployees.hidden = true;
  showMessage(employeeCountMessage);
  if (!valid) {
    employeeHint.textContent = "Enter valid employee and permit counts to set the required names.";
    labelEmployeeRows();
    return;
  }

  // A count correction can remove unused rows without losing names or saved reviews.
  let rows = employeeContainer.children.length;
  for (let index = rows - 1; index >= 0 && rows > count; index -= 1) {
    const row = employeeContainer.children[index];
    const hasDetails = Array.from(row.querySelectorAll("input")).some(input => input.value.trim());
    if (!row.dataset.saved && !hasDetails) {
      row.remove();
      rows -= 1;
    }
  }
  while (rows < Math.min(count, employeeRowLimit)) {
    addEmployee();
    rows += 1;
  }
  labelEmployeeRows();

  employeeHint.textContent = count === 0
    ? "No employee names are required for these counts."
    : "Enter one name per employee without a permit. Project and SD number are optional.";
  if (rows > count) {
    const excess = rows - count;
    showMessage(employeeCountMessage, `Remove ${numberFormat.format(excess)} employee ${excess === 1 ? "row" : "rows"} to match No permits. Removing a saved employee also removes their compliance case when you save.`, true);
  }
  if (rows < count) {
    showMoreEmployees.hidden = false;
    showMoreEmployees.textContent = `Show next ${numberFormat.format(Math.min(count - rows, EMPLOYEE_ROW_BATCH))} employee rows`;
  }
}

function clearEntryFieldError() {
  if (!invalidEntryField) return;
  invalidEntryField.removeAttribute("aria-invalid");
  invalidEntryField.removeAttribute("aria-describedby");
  entryFieldError.remove();
  invalidEntryField = null;
}

function markFormChanged() {
  formChanged = true;
  duplicateButton.hidden = true;
  showMessage(entryMessage);
  clearEntryFieldError();
}

function labelEmployeeRows() {
  Array.from(employeeContainer.children).forEach((row, index) => {
    row.querySelector(".employee-label").textContent = `Employee ${index + 1}`;
    row.querySelector(".remove-employee").setAttribute("aria-label", `Remove employee ${index + 1}`);
  });
}

function addEmployee(employee = {}) {
  const row = employeeTemplate.content.firstElementChild.cloneNode(true);
  const [name, project, sd] = row.querySelectorAll("input");
  row.dataset.caseId = employee.id ?? `case-${crypto.getRandomValues(new Uint32Array(4)).join("-")}`;
  if (employee.id) row.dataset.saved = "true";
  name.value = employee.name ?? "";
  project.value = employee.project ?? "";
  sd.value = employee.sd ?? "";
  row.querySelector(".remove-employee").addEventListener("click", () => {
    const index = Array.from(employeeContainer.children).indexOf(row);
    row.remove();
    markFormChanged();
    syncEmployeeRows();
    const nextRow = employeeContainer.children[index] ?? employeeContainer.lastElementChild;
    (nextRow?.querySelector("input") ?? permitCountInput).focus();
  });
  employeeContainer.append(row);
}

function readEntry() {
  const previous = records.find(record => record.date === editingDate);
  const previousCases = new Map((previous?.employees ?? []).map(employee => [employee.id, employee]));
  const employees = Array.from(employeeContainer.children, row => {
    const [name, project, sd] = row.querySelectorAll("input");
    const id = row.dataset.caseId;
    const review = previousCases.get(id);
    return {
      name: name.value.trim(), project: project.value.trim(), sd: sd.value.trim(), id,
      status: review?.status ?? "pending", reason: review?.reason ?? ""
    };
  });
  return {
    date: dateInput.value,
    employeeCount: employeeCountInput.valueAsNumber,
    projectCount: projectCountInput.valueAsNumber,
    permitCount: permitCountInput.valueAsNumber,
    ...(previous?.sourceNote ? { sourceNote: previous.sourceNote } : {}),
    employees
  };
}

function getEntryIssue(record) {
  if (!isValidDate(record.date)) return { field: dateInput, message: "Enter a valid date." };
  for (const [field, label] of [
    [employeeCountInput, "employee count"], [projectCountInput, "project count"], [permitCountInput, "overtime permit count"]
  ]) {
    if (field.validity.rangeOverflow) return { field, message: `The ${label} is too large.` };
    if (!isCount(field.valueAsNumber)) return { field, message: `Enter the ${label} as a nonnegative whole number.` };
  }
  const count = noPermits(record);
  if (count < 0) return { field: permitCountInput, message: "Overtime permits cannot exceed employees entered." };
  if (record.employees.length > count) return { focus: employeeCountMessage };

  const blank = record.employees.findIndex(employee => !employee.name);
  if (blank >= 0) {
    return {
      field: employeeContainer.children[blank].querySelector('[name="employeeName"]'),
      message: `Enter a name for employee ${blank + 1}.`
    };
  }
  if (record.employees.length < count) {
    return { focus: showMoreEmployees, message: "Show the remaining employee rows and enter a name for each before saving." };
  }
  const error = recordError(record);
  return error ? { message: error } : null;
}

function showEntryIssue({ field, focus, message }) {
  if (field) {
    invalidEntryField = field;
    field.setAttribute("aria-invalid", "true");
    field.setAttribute("aria-describedby", entryFieldError.id);
    entryFieldError.textContent = message;
    field.after(entryFieldError);
    field.focus();
  } else {
    showMessage(entryMessage, message, true);
    focus?.focus();
  }
}

function resetForm() {
  clearEntryFieldError();
  form.reset();
  dateInput.value = localToday();
  employeeContainer.replaceChildren();
  editingDate = null;
  formChanged = false;
  employeeRowLimit = EMPLOYEE_ROW_BATCH;
  duplicateButton.hidden = true;
  cancelButton.hidden = true;
  entryHeading.textContent = "Daily entry";
  showMessage(entryBacklogNote);
  saveButton.textContent = "Save entry";
  showMessage(entryMessage);
  syncEmployeeRows();
}

function editEntry(date) {
  const record = records.find(entry => entry.date === date);
  if (!record) return;
  if (editingDate !== date) {
    if (formChanged && !window.confirm("Discard the unsaved form changes and open this entry?")) return;
    resetForm();
    editingDate = date;
    dateInput.value = record.date;
    employeeCountInput.value = record.employeeCount;
    projectCountInput.value = record.projectCount;
    permitCountInput.value = record.permitCount;
    employeeRowLimit = Math.max(EMPLOYEE_ROW_BATCH, record.employees.length);
    record.employees.forEach(employee => addEmployee(employee));
    entryHeading.textContent = "Edit daily entry";
    showMessage(entryBacklogNote, record.sourceNote);
    saveButton.textContent = "Save changes";
    cancelButton.hidden = false;
    syncEmployeeRows();
  }
  dateInput.focus();
}

function deleteEntry(record) {
  const date = dateFormat.format(new Date(record.date));
  const linkedCases = record.employees.length > 0 ? " and its compliance cases" : "";
  if (!window.confirm(`Delete the entry for ${date}${linkedCases}?`)) return;
  records = records.filter(entry => entry.date !== record.date);
  const saved = saveRegister();
  if (editingDate === record.date) resetForm();
  renderRegister();
  showMessage(entryMessage, saved ? `Entry for ${date} deleted.` : "Entry removed for this session. Download a backup to keep the change.", !saved);
  dateInput.focus();
}

function matchesDateFilters(date, year, month) {
  return (!year || date.slice(0, 4) === year) && (!month || date.slice(5, 7) === month);
}

function matchesFilters(record) {
  return matchesDateFilters(record.date, yearFilter.value, monthFilter.value);
}

function isEmployeeVisible(employee) {
  return !hideUtilityNames || !/utility/i.test(employee.name);
}

function filteredRegisterEntries() {
  return records.filter(matchesFilters)
    .sort((first, second) => first.date.localeCompare(second.date))
    .map(record => {
      const employees = record.employees.filter(isEmployeeVisible);
      const excluded = record.employees.length - employees.length;
      return {
        record,
        employees,
        employeeCount: record.employeeCount - excluded,
        missing: noPermits(record) - excluded
      };
    });
}

function employeeStatus(record) {
  if (record.employeeCount === 0) return "No people entered";
  if (noPermits(record) === 0) return "Complete permits";
  return record.employees.length === 0 ? "No names entered" : "No names match the filter";
}

function appendEmployeeDetails(cell, { record, employees, missing }) {
  if (employees.length === 0) {
    cell.textContent = employeeStatus(record);
    cell.className = "employee-status";
    return;
  }
  const details = document.createElement("details");
  details.className = "employee-details";
  const summary = document.createElement("summary");
  summary.textContent = employees.length === record.employees.length
    ? `${employees.length} of ${numberFormat.format(missing)} named`
    : `${employees.length} of ${record.employees.length} names shown`;
  const list = document.createElement("ul");
  for (const employee of employees) {
    const item = document.createElement("li");
    item.textContent = employee.name;
    for (const [label, value] of [["Project", employee.project], ["SD", employee.sd]]) {
      if (value) {
        const field = document.createElement("small");
        field.textContent = `${label}: ${value}`;
        item.append(field);
      }
    }
    list.append(item);
  }
  details.append(summary, list);
  cell.append(details);
}

function renderRegisterRow(entry) {
  const { record, employeeCount, missing } = entry;
  const row = document.createElement("tr");
  const date = dateFormat.format(new Date(record.date));
  const dateCell = document.createElement("th");
  dateCell.scope = "row";
  const time = document.createElement("time");
  time.dateTime = record.date;
  time.textContent = date;
  dateCell.append(time);
  row.append(dateCell);

  for (const count of [employeeCount, record.projectCount, record.permitCount, missing]) {
    const cell = row.insertCell();
    cell.className = "number-cell";
    cell.textContent = numberFormat.format(count);
  }
  row.lastElementChild.classList.toggle("shortfall", missing > 0);
  const employeeCell = row.insertCell();
  appendEmployeeDetails(employeeCell, entry);
  if (record.sourceNote) {
    const note = document.createElement("details");
    note.className = "employee-details backlog-note";
    const summary = document.createElement("summary");
    summary.textContent = "Backlog note";
    const message = document.createElement("p");
    message.textContent = record.sourceNote;
    note.append(summary, message);
    employeeCell.append(note);
  }

  const actions = document.createElement("div");
  actions.className = "table-actions";
  for (const [label, action] of [["Edit", () => editEntry(record.date)], ["Delete", () => deleteEntry(record)]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-link";
    button.classList.toggle("is-danger", label === "Delete");
    button.textContent = label;
    button.setAttribute("aria-label", `${label} entry for ${date}`);
    button.addEventListener("click", action);
    actions.append(button);
  }
  row.insertCell().append(actions);
  return row;
}

function updateYearOptions(filter, entries) {
  const selected = filter.value;
  const years = new Set(entries.map(record => record.date.slice(0, 4)));
  if (selected) years.add(selected);
  const options = Array.from(years).sort().reverse().map(year => new Option(year, year));
  filter.replaceChildren(new Option("All years", ""), ...options);
  filter.value = selected;
}

function initializeMonthOptions(filter) {
  filter.append(new Option("All months", ""));
  for (let month = 0; month < 12; month += 1) {
    filter.append(new Option(monthFormat.format(Date.UTC(2000, month, 1)), String(month + 1).padStart(2, "0")));
  }
}

function renderRegister() {
  updateYearOptions(yearFilter, records);
  const visible = filteredRegisterEntries();
  const totals = { employees: 0n, projects: 0n, permits: 0n, "no-permits": 0n };
  for (const { record, employeeCount, missing } of visible) {
    totals.employees += BigInt(employeeCount);
    totals.projects += BigInt(record.projectCount);
    totals.permits += BigInt(record.permitCount);
    totals["no-permits"] += BigInt(missing);
  }
  for (const [metric, total] of Object.entries(totals)) {
    document.querySelector(`#total-${metric}`).textContent = numberFormat.format(total);
  }
  resultCount.textContent = `${visible.length} ${visible.length === 1 ? "entry" : "entries"} shown`;
  utilityFilterNote.hidden = !hideUtilityNames;
  registerRows.replaceChildren(...visible.map(renderRegisterRow));
  registerTable.hidden = visible.length === 0;
  exportButton.disabled = visible.length === 0;
  emptyState.hidden = visible.length > 0;
  emptyState.textContent = records.length === 0 ? "Your saved entries will appear here." : "No entries match these filters.";
  showMessage(exportMessage);
}

function downloadFile(name, contents, type) {
  const url = URL.createObjectURL(new Blob(contents, { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function csvCell(value) {
  if (typeof value === "number") return String(value);
  // Keep user-entered text beginning with a formula indicator as text in spreadsheets.
  const text = /^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(value) ? `'${value}` : value;
  return `"${text.replaceAll('"', '""')}"`;
}

function buildCsv(visible) {
  const rows = [["Date", "Count of employees entered", "Count of projects", "Count of OT permits", "No permits", "Names", "Project", "SD"]];
  for (const { record, employees, employeeCount, missing } of visible) {
    const [names, projects, sdNumbers] = employeeFields.map(field => employees.map(employee => employee[field] || "—").join("\r\n"));
    rows.push([
      record.date, employeeCount, record.projectCount, record.permitCount, missing,
      names || employeeStatus(record), projects, sdNumbers
    ]);
  }
  return `${rows.map(row => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

form.addEventListener("input", event => {
  markFormChanged();
  if (event.target === employeeCountInput || event.target === permitCountInput) syncEmployeeRows();
});
form.addEventListener("submit", event => {
  event.preventDefault();
  duplicateButton.hidden = true;
  clearEntryFieldError();
  showMessage(entryMessage);
  syncEmployeeRows();
  const record = readEntry();
  const issue = getEntryIssue(record);
  if (issue) {
    showEntryIssue(issue);
    return;
  }
  if (record.date !== editingDate && records.some(entry => entry.date === record.date)) {
    showMessage(entryMessage, "An entry already exists for this date.", true);
    duplicateButton.hidden = false;
    duplicateButton.focus();
    return;
  }
  const updated = editingDate !== null;
  records = [...records.filter(entry => entry.date !== editingDate), record];
  const saved = saveRegister();
  resetForm();
  renderRegister();
  const label = updated ? "Changes saved." : "Entry saved.";
  const filterNote = matchesFilters(record) ? "" : " This date is outside the current filters.";
  const message = saved ? label : "Entry kept for this session. Download a backup to keep it.";
  showMessage(entryMessage, message + filterNote, !saved);
  dateInput.focus();
});

showMoreEmployees.addEventListener("click", () => {
  const firstNewRow = employeeContainer.children.length;
  employeeRowLimit += EMPLOYEE_ROW_BATCH;
  showMessage(entryMessage);
  syncEmployeeRows();
  employeeContainer.children[firstNewRow]?.querySelector("input").focus();
});
duplicateButton.addEventListener("click", () => editEntry(dateInput.value));
cancelButton.addEventListener("click", () => {
  resetForm();
  dateInput.focus();
});
yearFilter.addEventListener("change", renderRegister);
monthFilter.addEventListener("change", renderRegister);

exportButton.addEventListener("click", () => {
  const visible = filteredRegisterEntries();
  downloadFile("overtime-permits.csv", ["\uFEFF", buildCsv(visible)], "text/csv;charset=utf-8");
  const hasSdValues = visible.some(({ employees }) => employees.some(employee => employee.sd));
  const idNote = hasSdValues ? " In Excel, import the SD column as Text to keep identifiers exactly as entered." : "";
  showMessage(exportMessage, `CSV downloaded.${idNote}`);
});

document.querySelector("#download-backup").addEventListener("click", () => {
  downloadFile(`overtime-permits-backup-${localToday()}.json`, [registerJson()], "application/json");
  showMessage(backupMessage, "Backup downloaded.");
});

document.querySelector("#restore-backup").addEventListener("click", () => backupInput.click());
backupInput.addEventListener("change", async () => {
  const [file] = backupInput.files;
  if (!file) return;
  backupInput.value = "";
  let restored;
  try {
    const text = await file.text();
    restored = readRegister(text);
  } catch (error) {
    const message = error instanceof SyntaxError ? "Choose a valid JSON backup from this tracker." : error.message;
    showMessage(backupMessage, `Backup could not be restored. ${message}`, true);
    return;
  }
  const willReplace = records.length > 0 || formChanged || !storageReadable;
  if (willReplace && !window.confirm("Replace the current register with the backup and clear the entry form?")) return;
  records = restored.records;
  // A restore replaces records without replaying a backlog already imported in this browser.
  for (const id of restored.importedBacklogs) importedBacklogs.add(id);
  const saved = saveRegister(true);
  yearFilter.value = "";
  monthFilter.value = "";
  resetForm();
  renderRegister();
  compliance.reset();
  const count = `${records.length} ${records.length === 1 ? "entry" : "entries"}`;
  showMessage(backupMessage, saved ? `Backup restored. ${count} loaded.` : `${count} restored for this session only.`, !saved);
});

initializeMonthOptions(monthFilter);
loadRegister();
addBundledBacklog();
resetForm();
renderRegister();
const compliance = initializeCompliance(() => records, saveRegister);
for (const button of utilityFilterButtons) {
  button.addEventListener("click", () => {
    hideUtilityNames = !hideUtilityNames;
    for (const toggle of utilityFilterButtons) toggle.setAttribute("aria-pressed", String(hideUtilityNames));
    renderRegister();
    compliance.refresh();
  });
}
