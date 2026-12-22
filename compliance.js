"use strict";

const REVIEW_STATUSES = {
  pending: "Pending",
  complied: "Complied",
  "not-complied": "Did not comply"
};
const ESCALATION_THRESHOLD = 3;

function groupComplianceCases(entries, year, month, status) {
  const groups = new Map();
  const newestFirst = [...entries].sort((first, second) => second.date.localeCompare(first.date));
  for (const { date, employees } of newestFirst) {
    const dateIsVisible = matchesDateFilters(date, year, month);
    for (const employee of employees) {
      if (!isEmployeeVisible(employee)) continue;
      const key = employee.name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
      if (!groups.has(key)) groups.set(key, { key, name: employee.name, dates: new Set(), visibleCases: [] });
      const group = groups.get(key);
      if (employee.status === "not-complied") group.dates.add(date);
      if (dateIsVisible && (!status || status === employee.status)) {
        group.visibleCases.push({ date, employee, groupKey: key });
      }
    }
  }
  return [...groups.values()]
    .filter(group => group.visibleCases.length > 0)
    .sort((first, second) => second.dates.size - first.dates.size || first.name.localeCompare(second.name));
}

function initializeCompliance(getRecords, persist) {
  const permitPage = document.querySelector("#permit-page");
  const page = document.querySelector("#compliance-page");
  const permitLink = document.querySelector("#permit-link");
  const reviewLink = document.querySelector("#compliance-link");
  const reviewHeading = document.querySelector("#compliance-heading");
  const yearFilter = document.querySelector("#review-year");
  const monthFilter = document.querySelector("#review-month");
  const statusFilter = document.querySelector("#review-status");
  const reviewTable = document.querySelector("#review-table");
  const reviewRows = document.querySelector("#review-rows");
  const resultCount = document.querySelector("#review-result-count");
  const emptyState = document.querySelector("#review-empty");
  const caseTableTemplate = document.querySelector("#case-table-template");
  const reviewMessage = document.querySelector("#review-message");
  const chart = document.querySelector("#review-chart");
  const chartEmpty = document.querySelector("#review-chart-empty");
  const chartKey = document.querySelector("#review-chart-key");
  const reasonDialog = document.querySelector("#reason-dialog");
  const reasonContext = document.querySelector("#reason-context");
  const reasonInput = document.querySelector("#reason-input");
  const reasonError = document.querySelector("#reason-error");
  const clearReasonButton = document.querySelector("#clear-reason");

  const expandedGroups = new Set();
  const caseRows = new Map();
  const employeeButtons = new Map();
  let editingReason = null;

  function focusCase(review, action) {
    const row = caseRows.get(review.employee.id);
    const button = row?.querySelector(`[data-review-action="${action}"]`) ?? row?.querySelector("button");
    (button ?? employeeButtons.get(review.groupKey) ?? statusFilter).focus();
  }

  function saveReview(review, action, successMessage) {
    const saved = persist();
    renderReview();
    showMessage(reviewMessage, saved ? successMessage : "Change kept for this session. Download a backup to keep it.", !saved);
    focusCase(review, action);
  }

  function setStatus(review, status) {
    if (review.employee.status === status) return;
    review.employee.status = status;
    saveReview(review, status, `Review saved for ${review.employee.name}.`);
  }

  function openReason(review) {
    editingReason = review;
    reasonContext.textContent = `${review.employee.name} · ${dateFormat.format(new Date(review.date))}`;
    reasonInput.value = review.employee.reason;
    clearReasonButton.hidden = !review.employee.reason;
    resetReasonValidation();
    reasonDialog.showModal();
  }

  function resetReasonValidation() {
    reasonInput.removeAttribute("aria-invalid");
    showMessage(reasonError);
  }

  function commitReason(reason) {
    const review = editingReason;
    if (!review) return;
    review.employee.reason = reason;
    reasonDialog.close();
    saveReview(review, "reason", `Reason ${reason ? "saved" : "cleared"} for ${review.employee.name}.`);
  }

  function addAction(container, action, label, classes, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `button ${classes}`;
    button.dataset.reviewAction = action;
    button.textContent = label;
    button.addEventListener("click", handler);
    container.append(button);
    return button;
  }

  function renderCase(review) {
    const { date, employee } = review;
    const row = document.createElement("tr");
    const dateCell = document.createElement("th");
    dateCell.scope = "row";
    const time = document.createElement("time");
    time.dateTime = date;
    time.textContent = dateFormat.format(new Date(date));
    dateCell.append(time);
    row.append(dateCell);
    for (const [label, value] of [["Project", employee.project], ["SD", employee.sd]]) {
      const cell = row.insertCell();
      cell.dataset.label = label;
      cell.textContent = value || "—";
    }

    const badge = document.createElement("span");
    badge.className = `review-badge ${employee.status}`;
    badge.textContent = REVIEW_STATUSES[employee.status];
    const statusCell = row.insertCell();
    statusCell.dataset.label = "Status";
    statusCell.append(badge);

    const reason = row.insertCell();
    reason.className = "case-reason";
    reason.dataset.label = "Reason";
    reason.textContent = employee.reason || "—";

    const actions = document.createElement("div");
    actions.className = "case-actions";
    for (const [status, label] of [["complied", "✓ Complied"], ["not-complied", "✕ Did not comply"]]) {
      const button = addAction(actions, status, label, `case-action ${status}`, () => setStatus(review, status));
      button.setAttribute("aria-pressed", String(employee.status === status));
    }
    addAction(actions, "reason", employee.reason ? "Edit reason" : "Add reason", "button-link", () => openReason(review));
    if (employee.status !== "pending") {
      addAction(actions, "pending", "Reset to pending", "button-link", () => setStatus(review, "pending"));
    }
    row.insertCell().append(actions);
    caseRows.set(employee.id, row);
    return row;
  }

  function renderGroup(group, index) {
    const row = document.createElement("tr");
    row.className = "review-person-row";
    const employeeCell = document.createElement("th");
    employeeCell.scope = "row";
    row.append(employeeCell);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "case-toggle";
    toggle.textContent = group.name;
    employeeCell.append(toggle);
    employeeButtons.set(group.key, toggle);

    for (const count of [group.dates.size, group.visibleCases.length]) {
      const cell = row.insertCell();
      cell.className = "number-cell";
      cell.textContent = numberFormat.format(count);
    }
    const escalation = row.insertCell();
    if (group.dates.size >= ESCALATION_THRESHOLD) {
      const badge = document.createElement("span");
      badge.className = "review-badge escalation";
      badge.textContent = "Escalation review";
      escalation.append(badge);
    } else {
      escalation.textContent = "—";
    }

    const detailRow = document.createElement("tr");
    detailRow.id = `case-details-${index}`;
    detailRow.className = "review-detail-row";
    const detailCell = detailRow.insertCell();
    detailCell.colSpan = 4;
    toggle.setAttribute("aria-controls", detailRow.id);

    function showDetails(open) {
      detailRow.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      if (open && !detailCell.firstChild) {
        const detail = caseTableTemplate.content.firstElementChild.cloneNode(true);
        detail.setAttribute("aria-label", `Cases for ${group.name}`);
        const rows = detail.querySelector("tbody");
        for (const review of group.visibleCases) rows.append(renderCase(review));
        detailCell.append(detail);
      }
    }

    showDetails(expandedGroups.has(group.key));
    toggle.addEventListener("click", () => {
      if (expandedGroups.has(group.key)) expandedGroups.delete(group.key);
      else expandedGroups.add(group.key);
      showDetails(expandedGroups.has(group.key));
    });
    return [row, detailRow];
  }

  function renderChart(groups) {
    const ranked = groups.filter(group => group.dates.size > 0).slice(0, 10);
    const max = Math.max(ESCALATION_THRESHOLD + 1, ranked[0]?.dates.size ?? 0);
    chart.style.setProperty("--threshold", `${100 * ESCALATION_THRESHOLD / max}%`);
    chart.replaceChildren();
    for (const group of ranked) {
      const count = group.dates.size;
      const item = document.createElement("li");
      const label = document.createElement("div");
      label.className = "chart-label";
      const name = document.createElement("span");
      name.textContent = group.name;
      const total = document.createElement("strong");
      total.textContent = numberFormat.format(count);
      label.append(name, total);

      const track = document.createElement("div");
      track.className = "chart-track";
      track.setAttribute("aria-hidden", "true");
      const bar = document.createElement("span");
      bar.className = "chart-bar";
      bar.classList.toggle("escalation", count >= ESCALATION_THRESHOLD);
      bar.style.width = `${100 * count / max}%`;
      track.append(bar);
      item.append(label, track);
      chart.append(item);
    }
    chart.hidden = ranked.length === 0;
    chartKey.hidden = chart.hidden;
    chartEmpty.hidden = !chart.hidden;
  }

  function renderReview() {
    const entries = getRecords();
    updateYearOptions(yearFilter, entries.filter(entry => entry.employees.some(isEmployeeVisible)));
    const groups = groupComplianceCases(entries, yearFilter.value, monthFilter.value, statusFilter.value);
    const rows = document.createDocumentFragment();
    const totals = { pending: 0, complied: 0, "not-complied": 0, escalation: 0 };
    let caseCount = 0;
    caseRows.clear();
    employeeButtons.clear();
    for (const [index, group] of groups.entries()) {
      rows.append(...renderGroup(group, index));
      if (group.dates.size >= ESCALATION_THRESHOLD) totals.escalation += 1;
      for (const { employee } of group.visibleCases) totals[employee.status] += 1;
      caseCount += group.visibleCases.length;
    }
    reviewRows.replaceChildren(rows);
    for (const [status, count] of Object.entries(totals)) {
      document.querySelector(`#review-total-${status}`).textContent = numberFormat.format(count);
    }
    resultCount.textContent = `${groups.length} ${groups.length === 1 ? "employee" : "employees"} · ${caseCount} ${caseCount === 1 ? "case" : "cases"} shown`;
    reviewTable.hidden = groups.length === 0;
    emptyState.hidden = !reviewTable.hidden;
    emptyState.textContent = entries.some(entry => entry.employees.length > 0)
      ? "No cases match these filters." : "Add an employee without a permit in the register to create a case.";
    renderChart(groups);
  }

  function refresh() {
    if (page.hidden) return;
    showMessage(reviewMessage);
    renderReview();
  }

  function renderPage(moveFocus) {
    const reviewIsActive = window.location.hash === "#compliance";
    permitPage.hidden = reviewIsActive;
    page.hidden = !reviewIsActive;
    permitLink.removeAttribute("aria-current");
    reviewLink.removeAttribute("aria-current");
    (reviewIsActive ? reviewLink : permitLink).setAttribute("aria-current", "page");
    document.title = reviewIsActive ? "Compliance Review | Overtime Permit Tracker" : "Overtime Permit Tracker";
    refresh();
    if (moveFocus) {
      window.scrollTo(0, 0);
      (reviewIsActive ? reviewHeading : document.querySelector("#entry-heading")).focus({ preventScroll: true });
    }
  }

  document.querySelector("#reason-form").addEventListener("submit", event => {
    event.preventDefault();
    const reason = reasonInput.value.trim();
    if (!reason) {
      const message = clearReasonButton.hidden
        ? "Enter a reason, or choose Cancel to leave it blank."
        : "Enter a reason, or choose Clear reason to remove the saved reason.";
      reasonInput.setAttribute("aria-invalid", "true");
      showMessage(reasonError, message, true);
      reasonInput.focus();
      return;
    }
    commitReason(reason);
  });
  reasonInput.addEventListener("input", resetReasonValidation);
  clearReasonButton.addEventListener("click", () => commitReason(""));
  document.querySelector("#cancel-reason").addEventListener("click", () => reasonDialog.close());
  reasonDialog.addEventListener("close", () => {
    if (!reasonDialog.open) editingReason = null;
  });

  initializeMonthOptions(monthFilter);
  statusFilter.append(new Option("All statuses", ""));
  for (const [status, label] of Object.entries(REVIEW_STATUSES)) statusFilter.append(new Option(label, status));
  for (const filter of [yearFilter, monthFilter, statusFilter]) {
    filter.addEventListener("change", refresh);
  }
  window.addEventListener("hashchange", () => renderPage(true));
  renderPage(false);

  return {
    refresh,
    reset() {
      expandedGroups.clear();
      yearFilter.value = "";
      monthFilter.value = "";
      statusFilter.value = "";
      refresh();
    }
  };
}
