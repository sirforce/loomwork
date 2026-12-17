---
{
  "title": "Payroll export, without the spreadsheet in the middle",
  "author": "theo-marchetti",
  "categories": ["product"],
  "tags": ["payroll", "labor-costs", "release-notes"],
  "published_at": "2026-06-16T15:00:00.000Z",
  "summary": "Relay 5.5 lets you map hours and earning codes to your payroll provider's import format once. Here's why we built it as a mapping instead of a list of integrations.",
  "featured_image": "media:mock-timesheets.png",
  "featured_image_alt": "Relay timesheets with scheduled and worked hours and an Export to payroll button",
  "seo": {
    "title": "Payroll export without the spreadsheet | Relay",
    "description": "Relay 5.5 maps hours and earning codes to your payroll provider's import format once, so every pay period is a single export.",
    "og_image": "media:mock-timesheets.png",
    "og_image_alt": "Relay timesheets with scheduled and worked hours and an Export to payroll button",
    "schema_type": "BlogPosting",
    "answer": "Relay's payroll export with column mapping lets admins match Relay's hours to their payroll provider's import file once: column names and order, date format, employee IDs and earning codes for regular, overtime, holiday and time-off hours. After that, each pay period's approved timesheets export as one file ready to upload."
  }
}
---
For most of our customers, payroll day used to look like this: export hours from Relay, open the file in a spreadsheet, rename the columns, add employee IDs from another sheet, split overtime into its own line, change the date format, save, upload, and hope.

Each step is small. Together they took a couple of hours every pay period, and each was a chance to make a mistake that someone would notice on their payslip.

## Why not just build integrations?

The obvious answer is a direct connection to each payroll provider. We looked hard at it. There are dozens of providers our customers use, many with regional versions, and several don't offer an import API at all. The ones that do change it often.

What every provider does accept is a file. The differences are in the details: which columns, in what order, with what names, which date format, and which earning codes. So instead of building forty integrations, we built one export that can be shaped to match any of them.

## How column mapping works

Under *Timesheets → Export settings*, you start from one of the common layouts or from scratch, then:

- **Choose columns** from everything Relay knows about a timesheet: employee, payroll ID, location, department, date, hours, earning code, rate, premium.
- **Order and rename them** to match your provider's sample file exactly.
- **Map earning codes.** Relay splits hours into regular, overtime, holiday and each kind of paid time off. You map each to your provider's codes, such as REG, OT, HOL and PTO.
- **Pick formats** for dates, decimals and how hours are rounded.

Save it once. Every export after that uses the mapping, for any pay period, location or department.

![An open notebook and a cup of coffee on a desk](media:notebook-coffee.jpg "Most teams set up their mapping in under an hour using their provider's sample file.")

## Only approved hours

An export is only as good as the timesheets in it. Relay flags anything that needs a look before payroll: late clock-outs, missed breaks, shifts much longer than scheduled, and overnight shifts that cross the end of the pay week. Exports only include approved timesheets, and Relay tells you if any are still waiting.

## Seeing the cost before payroll, too

Timesheets close the loop that the schedule starts. With pay rates in Relay, every shift has a cost from the moment it's scheduled, and the labor report compares scheduled cost, worked cost and budget for each week and location.

![A labor cost report with weekly bars by location and a budget line](media:mock-labor-report.png "Scheduled cost, worked cost and budget, by week and location.")

That means the payroll total is rarely a surprise. If a week ran over, you saw it in the report days before the export.

## Early results

Forty-two Business customers used column mapping before release. On average, the time from "pay period ends" to "file uploaded" went from 2 hours 40 minutes to 25 minutes. The biggest saving was the employee ID lookup, which disappears once payroll IDs are stored in Relay.

The most common setup mistake was column names that didn't quite match, such as "Employee Id" instead of "Employee ID". Relay now warns when a header looks close to, but not exactly like, a known layout.

## Try it

Payroll export with column mapping is available on Business and Enterprise plans. The [payroll export guide](/guides/export-hours-to-payroll) walks through setup, including how to check your first export against the timesheets before you run payroll.
