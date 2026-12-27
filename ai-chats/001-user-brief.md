# User brief — FileSure Company Story (verbatim)

Build the complete FileSure – Company Story project.

IMPORTANT: Focus entirely on building the project. Do not teach me programming or give me lengthy explanations. I will learn the implementation later with ChatGPT.

1. INSPECT THE WORKSPACE
- Inspect the existing workspace and files.
- Find and read the supplied filings.json completely.
- Understand the data structure and all filing records.
- Reuse existing working code where appropriate.
- Do not modify unrelated projects or files.

2. TECHNOLOGY
Use:
- HTML5
- CSS3
- Vanilla JavaScript
- JSON
- SVG charts

Avoid paid APIs, subscriptions, unnecessary frameworks and backend services.

3. APPLICATION FEATURES

A. Company overview
- Company name
- Incorporation date
- Initial directors
- Reporting period
- Number of filing records

B. Financial dashboard
- Latest revenue
- Latest profit
- Profit margin
- Revenue growth
- Profit growth

C. Financial charts
- Revenue by financial year
- Profit by financial year
- Positive and negative profit distinction
- Tooltips
- Missing-year gaps

D. Company timeline
Show all important events chronologically:
- Incorporation
- Share allotment
- Loan registration
- Loan repayment
- Director changes
- Accounts filings
- Revised accounts
- Annual returns

E. Company story
Create a clear, business-owner-friendly narrative explaining the company's journey year by year.

F. Data anomalies
Identify and explain:
- Duplicate S1081 filing.
- Revised FY 2021-22 accounts (S1166 and S1171).
- Missing FY 2020-21 accounts.
- Loan repayment dated before loan registration.
- Unusual revenue movements in FY 2022-23, FY 2023-24 and FY 2024-25.
- Mixed financial units.

G. Data quality and methodology
Explain how duplicates, revised filings, missing years, mixed units and suspicious records are handled.

4. DATA ACCURACY

Use the supplied JSON as the source of truth.

Normalize financial values into ₹ lakh:
- INR: divide by 100000.
- Lakhs: leave unchanged.
- Crores: multiply by 100.

Use revised filing S1171 as the primary FY 2021-22 financial record while retaining S1166 for transparency.

Important:
- Never invent financial figures.
- Never treat missing data as zero.
- Never silently correct suspicious records.
- Never hide data-quality problems.
- Never make unsupported claims about the company.

5. DESIGN

Create a minimal, premium financial SaaS dashboard.

Visual direction:
- Off-white background.
- White cards.
- Dark navy typography.
- Muted green for positive values.
- Muted red for negative values.
- Amber for warnings.
- Professional typography.
- Clean spacing.
- Subtle borders and shadows.
- Minimal animations.

Make the application responsive on desktop and mobile.

6. ERROR HANDLING

Handle:
- Empty JSON.
- Invalid JSON.
- Missing properties.
- Missing financial values.
- Unsupported units.
- Invalid dates.
- Duplicate records.
- Long filing histories.

The application must show understandable errors instead of crashing.

7. PROJECT STRUCTURE

Prepare the following:

filesure-company-story/
    index.html
    styles.css
    app.js
    data/
        filings.json
    README.md
    .gitignore
    ai-chats/

Keep the code organized and maintainable.

8. TESTING

Actually run and verify:
- Financial calculations.
- Unit conversions.
- Duplicate detection.
- Revised filing selection.
- Missing-year handling.
- Timeline sorting.
- Revenue and profit charts.
- Mobile responsiveness.
- Empty JSON.
- Invalid JSON.
- Browser console errors.

Fix any problems you discover.
Do not claim that tests passed unless you actually ran them.

9. FINAL PREPARATION

Prepare the application for free GitHub Pages hosting.
Do not deploy, publish, push to GitHub or perform unrelated file operations without my approval.
Preserve the actual, unedited AI conversation history. Do not fabricate or reconstruct conversations.

10. FINAL REPORT

After implementation, report:
- Features completed.
- Files created or modified.
- Actual test results.
- Known limitations.
- How to run the application locally.
- GitHub Pages deployment instructions.
- Remaining tasks.

Your priority is to deliver a complete, accurate, polished and working FileSure Company Story application.

Start by inspecting the workspace and the supplied JSON. Then build and test the complete project.
