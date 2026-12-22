# Overtime Permit Tracker

An offline tracker for daily overtime permits and employee compliance. It uses plain HTML, CSS, and JavaScript and runs directly in your browser without installation, dependencies, or a server.

## Getting started

Keep the project files together in one folder and open [index.html](index.html) in a browser such as Chrome. Use the **Permit Register** and **Compliance Review** tabs to switch between pages.

The January–July 2026 backlog is added on the first launch with the backlog file present. Dates already saved in your browser take priority. In the register, expand **Backlog note** on dates where the source counts or names need checking.

## Permit Register

1. Select a date and enter the employee, project, and overtime permit counts. Enter `0` when a count is zero.
2. **No permits** is calculated by subtracting overtime permits from employees entered. The form creates one required name field per missing permit. Project and SD number are optional. For longer lists, use **Show next … employee rows** to reveal the remaining fields.
3. Select **Save entry**. The register keeps one entry per date. Use **Edit** or **Delete** in the table to manage an existing entry.

If you lower the **No permits** count after entering names, remove the surplus rows before saving. If you remove a saved employee row, saving the edit also removes its linked compliance case.

Use the **Year** and **Month** filters to narrow the register. **Export CSV for Excel** downloads `overtime-permits.csv` with one row per displayed date. To preserve leading zeros in SD numbers, import the SD column into Excel as **Text**.

Select **Hide Utility names** on either page to hide employees whose names contain `Utility`, regardless of capitalization. On the Permit Register, **Employees entered** and **No permits** exclude hidden names in the totals, daily rows, and CSV export. Project and overtime permit counts come from the daily records. The filter also applies to the compliance table, totals, and chart. Select the button again to see all names and counts.

## Compliance Review

Each named employee in the register starts with a **Pending** case. The review uses the date, project, and SD number from the daily entry. Expand an employee row to review each case, and use the **Year**, **Month**, and **Status** filters to narrow the list.

- **✓ Complied** closes the case. **✕ Did not comply** counts toward the employee’s violation total. **Reset to pending** puts the case back into review.
- Use **Add reason** or **Edit reason** to save an optional note. Use **Clear reason** to remove a saved note.
- The tracker groups entries by employee name across projects and SD numbers. Only confirmed violations count, with a maximum of one per employee per date. Three distinct violation dates trigger an **Escalation review** flag.
- The horizontal bar chart ranks up to 10 employees in the current view by their all-time violation count. Month and year filters change the cases shown while all saved dates contribute to the counts and escalation flags.

## Local storage and backups

The tracker saves entries and reviews in the browser. Reopen the same `index.html` file in the same browser profile for everyday use.

- **Download backup** saves the full register and its compliance reviews as a JSON file, regardless of the current filters. Download a backup before moving the app, switching browsers, or clearing browser data.
- **Restore backup** loads an existing JSON backup. When prompted, confirm that you want to replace the current register with the backup. Older tracker backups are supported.
- If the tracker reports that changes are in the current session only, download a backup before closing the page.

## Project files

| File | Purpose |
| --- | --- |
| [index.html](index.html) | App entry point with both pages |
| [styles.css](styles.css) | Red theme and responsive layouts |
| [app.js](app.js) | Daily entry, browser storage, backups, and CSV export |
| [compliance.js](compliance.js) | Compliance cases, review actions, and the violation chart |
| [backlog-2026.js](backlog-2026.js) | January–July 2026 backlog entries |
