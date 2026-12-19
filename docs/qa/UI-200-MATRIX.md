# E2M UI Test Matrix — 200 Cases

Execution: **200 PASS, 0 FAIL, 0 BLOCKED, 0 NOT RUN** in Chromium 144 using Python Playwright 1.57.0.

The suite loads the actual project HTML, CSS, shared JavaScript and feature modules. Same-origin API calls are intercepted and served deterministic isolated fixtures. These are real browser-rendered UI tests, but not live Express/Supabase integration tests.

| ID | Page | Test case | Result |
|---|---|---|---|
| `UI-001` | dashboard | Dashboard renders the authenticated shell | PASS |
| `UI-002` | dashboard | Dashboard renders the main content landmark | PASS |
| `UI-003` | dashboard | Dashboard sets a page-specific document title | PASS |
| `UI-004` | tasks | Tasks renders the authenticated shell | PASS |
| `UI-005` | tasks | Tasks renders the main content landmark | PASS |
| `UI-006` | tasks | Tasks sets a page-specific document title | PASS |
| `UI-007` | team | Team renders the authenticated shell | PASS |
| `UI-008` | team | Team renders the main content landmark | PASS |
| `UI-009` | team | Team sets a page-specific document title | PASS |
| `UI-010` | messages | Messages renders the authenticated shell | PASS |
| `UI-011` | messages | Messages renders the main content landmark | PASS |
| `UI-012` | messages | Messages sets a page-specific document title | PASS |
| `UI-013` | reports | Reports renders the authenticated shell | PASS |
| `UI-014` | reports | Reports renders the main content landmark | PASS |
| `UI-015` | reports | Reports sets a page-specific document title | PASS |
| `UI-016` | analytics | Analytics renders the authenticated shell | PASS |
| `UI-017` | analytics | Analytics renders the main content landmark | PASS |
| `UI-018` | analytics | Analytics sets a page-specific document title | PASS |
| `UI-019` | organization | Organization renders the authenticated shell | PASS |
| `UI-020` | organization | Organization renders the main content landmark | PASS |
| `UI-021` | organization | Organization sets a page-specific document title | PASS |
| `UI-022` | notifications | Notifications renders the authenticated shell | PASS |
| `UI-023` | notifications | Notifications renders the main content landmark | PASS |
| `UI-024` | notifications | Notifications sets a page-specific document title | PASS |
| `UI-025` | settings | Settings renders the authenticated shell | PASS |
| `UI-026` | settings | Settings renders the main content landmark | PASS |
| `UI-027` | settings | Settings sets a page-specific document title | PASS |
| `UI-028` | profile | Profile renders the authenticated shell | PASS |
| `UI-029` | profile | Profile renders the main content landmark | PASS |
| `UI-030` | profile | Profile sets a page-specific document title | PASS |
| `UI-031` | review | Review queue renders the authenticated shell | PASS |
| `UI-032` | review | Review queue renders the main content landmark | PASS |
| `UI-033` | review | Review queue sets a page-specific document title | PASS |
| `UI-034` | task | Task renders the authenticated shell | PASS |
| `UI-035` | task | Task renders the main content landmark | PASS |
| `UI-036` | task | Task sets a page-specific document title | PASS |
| `UI-037` | index | index renders meaningful page content | PASS |
| `UI-038` | index | index includes the shared E2M brand styles | PASS |
| `UI-039` | login | login renders meaningful page content | PASS |
| `UI-040` | login | login includes the shared E2M brand styles | PASS |
| `UI-041` | signup | signup renders meaningful page content | PASS |
| `UI-042` | signup | signup includes the shared E2M brand styles | PASS |
| `UI-043` | forgot-password | forgot-password renders meaningful page content | PASS |
| `UI-044` | forgot-password | forgot-password includes the shared E2M brand styles | PASS |
| `UI-045` | reset-password | reset-password renders meaningful page content | PASS |
| `UI-046` | reset-password | reset-password includes the shared E2M brand styles | PASS |
| `UI-047` | onboarding | onboarding renders meaningful page content | PASS |
| `UI-048` | onboarding | onboarding includes the shared E2M brand styles | PASS |
| `UI-049` | terms | terms renders meaningful page content | PASS |
| `UI-050` | terms | terms includes the shared E2M brand styles | PASS |
| `UI-051` | privacy | privacy renders meaningful page content | PASS |
| `UI-052` | privacy | privacy includes the shared E2M brand styles | PASS |
| `UI-053` | security | security renders meaningful page content | PASS |
| `UI-054` | security | security includes the shared E2M brand styles | PASS |
| `UI-055` | acceptable-use | acceptable-use renders meaningful page content | PASS |
| `UI-056` | acceptable-use | acceptable-use includes the shared E2M brand styles | PASS |
| `UI-057` | dpa | dpa renders meaningful page content | PASS |
| `UI-058` | dpa | dpa includes the shared E2M brand styles | PASS |
| `UI-059` | cookies | cookies renders meaningful page content | PASS |
| `UI-060` | cookies | cookies includes the shared E2M brand styles | PASS |
| `UI-061` | copyright | copyright renders meaningful page content | PASS |
| `UI-062` | copyright | copyright includes the shared E2M brand styles | PASS |
| `UI-063` | dashboard | Official E2M logo is rendered | PASS |
| `UI-064` | dashboard | Main navigation is labelled for assistive technology | PASS |
| `UI-065` | dashboard | Sidebar is labelled as main navigation | PASS |
| `UI-066` | dashboard | A skip link targets the main content | PASS |
| `UI-067` | dashboard | Workspace identity appears in the shell | PASS |
| `UI-068` | dashboard | Owner role appears in workspace identity | PASS |
| `UI-069` | dashboard | Search control has an accessible name | PASS |
| `UI-070` | dashboard | Notifications control has an accessible name | PASS |
| `UI-071` | dashboard | Account menu trigger has an accessible name | PASS |
| `UI-072` | dashboard | Account menu starts in a closed state | PASS |
| `UI-073` | dashboard | Profile menu includes a sign-out action | PASS |
| `UI-074` | dashboard | Application has a status live region | PASS |
| `UI-075` | dashboard | Active navigation state is identified | PASS |
| `UI-076` | dashboard | All shared CSS layers are loaded | PASS |
| `UI-077` | dashboard | Canonical E2M namespace is present | PASS |
| `UI-078` | dashboard | Feature adapter namespace is present | PASS |
| `UI-079` | dashboard | The compatibility bridge is active | PASS |
| `UI-080` | dashboard | The API adapter detects versioned API mode | PASS |
| `UI-081` | dashboard | Dashboard shows company overview for owner scope | PASS |
| `UI-082` | dashboard | Dashboard renders KPI group | PASS |
| `UI-083` | dashboard | Dashboard renders task status breakdown | PASS |
| `UI-084` | dashboard | Dashboard renders completion trend | PASS |
| `UI-085` | dashboard | Dashboard renders upcoming deadlines | PASS |
| `UI-086` | dashboard | Dashboard renders review queue summary | PASS |
| `UI-087` | dashboard | Dashboard renders my open tasks section | PASS |
| `UI-088` | dashboard | Dashboard renders workload when workspace scope permits | PASS |
| `UI-089` | dashboard | Dashboard date range selector is available | PASS |
| `UI-090` | dashboard | Dashboard customize button exposes an accessible state | PASS |
| `UI-091` | dashboard | Dashboard customize button opens widget controls | PASS |
| `UI-092` | dashboard | Dashboard date filter changes the requested range | PASS |
| `UI-093` | dashboard | Dashboard has no fabricated zero-only KPI values | PASS |
| `UI-094` | dashboard | Dashboard contains no horizontal overflow at desktop | PASS |
| `UI-095` | dashboard | Dashboard primary content becomes visible after reveal initialization | PASS |
| `UI-096` | tasks | Task workspace displays task table | PASS |
| `UI-097` | tasks | Task workspace displays task title from API data | PASS |
| `UI-098` | tasks | Task statuses are represented in the list | PASS |
| `UI-099` | tasks | Task priority is visible | PASS |
| `UI-100` | tasks | Task due date is visible | PASS |
| `UI-101` | tasks | Task filter tabs are rendered | PASS |
| `UI-102` | tasks | Status filter is rendered | PASS |
| `UI-103` | tasks | Priority filter is rendered | PASS |
| `UI-104` | tasks | New task action is available to the owner | PASS |
| `UI-105` | tasks | Task table has a semantic caption | PASS |
| `UI-106` | tasks | Task table has column headers | PASS |
| `UI-107` | tasks | Task details panel has a selection hint | PASS |
| `UI-108` | tasks | Task creation opens a real dialog or form | PASS |
| `UI-109` | tasks | Templates tab is exposed | PASS |
| `UI-110` | tasks | Recurring tab is exposed | PASS |
| `UI-111` | tasks | Task priority options include urgent | PASS |
| `UI-112` | tasks | Task status options include blocked | PASS |
| `UI-113` | tasks | Task progress does not exceed its permitted pre-submit limit | PASS |
| `UI-114` | tasks | Task rows can be selected by keyboard | PASS |
| `UI-115` | tasks | Task list uses a semantic table with responsive table rules | PASS |
| `UI-116` | tasks | Task view respects page motion classes | PASS |
| `UI-117` | tasks | Task screen has no desktop horizontal overflow | PASS |
| `UI-118` | team | Team directory renders member table | PASS |
| `UI-119` | team | Team directory shows first employee | PASS |
| `UI-120` | team | Team directory shows a second member | PASS |
| `UI-121` | team | Member search has accessible label | PASS |
| `UI-122` | team | Department filter is available | PASS |
| `UI-123` | team | Role filter is available | PASS |
| `UI-124` | team | Membership status filter is available | PASS |
| `UI-125` | team | Team tabs include directory | PASS |
| `UI-126` | team | Team tabs include departments | PASS |
| `UI-127` | team | Team tabs include job titles | PASS |
| `UI-128` | team | Team tabs include permission management | PASS |
| `UI-129` | team | Team table separates title and security role columns | PASS |
| `UI-130` | team | Selecting a member reveals details | PASS |
| `UI-131` | team | Team rows support keyboard focus | PASS |
| `UI-132` | team | Team view has no desktop horizontal overflow | PASS |
| `UI-133` | messages | Messaging page has conversation list | PASS |
| `UI-134` | messages | Messaging page has new conversation action | PASS |
| `UI-135` | messages | Messaging page has a message composer | PASS |
| `UI-136` | messages | Messaging composer send control exists | PASS |
| `UI-137` | messages | Messaging empty state is informative | PASS |
| `UI-138` | messages | Messaging page explains conversation privacy | PASS |
| `UI-139` | messages | New conversation button opens creation UI | PASS |
| `UI-140` | messages | Composer prevents empty text through form semantics | PASS |
| `UI-141` | messages | Messaging page contains no unsafe external links | PASS |
| `UI-142` | messages | Messaging page has responsive main layout | PASS |
| `UI-143` | messages | Messaging page has clear thread selection guidance | PASS |
| `UI-144` | messages | Messaging page is keyboard navigable | PASS |
| `UI-145` | messages | Messaging page has no desktop horizontal overflow | PASS |
| `UI-146` | reports | Reports page has range filter | PASS |
| `UI-147` | reports | Reports page has department filter | PASS |
| `UI-148` | reports | Reports page has priority filter | PASS |
| `UI-149` | reports | Reports page renders summary KPIs | PASS |
| `UI-150` | reports | Reports page renders task status summary | PASS |
| `UI-151` | reports | Reports page renders priority summary | PASS |
| `UI-152` | reports | Reports page renders workload summary | PASS |
| `UI-153` | reports | Reports page offers overdue CSV action | PASS |
| `UI-154` | reports | Reports page offers authorized all-tasks CSV action | PASS |
| `UI-155` | reports | Reports filters issue data requests | PASS |
| `UI-156` | analytics | Analytics page renders completion metrics | PASS |
| `UI-157` | analytics | Analytics page renders status distribution chart | PASS |
| `UI-158` | analytics | Analytics page renders trend chart | PASS |
| `UI-159` | analytics | Analytics page renders priority chart | PASS |
| `UI-160` | analytics | Analytics page renders workload chart | PASS |
| `UI-161` | analytics | Analytics page includes date range control | PASS |
| `UI-162` | analytics | Analytics page includes department filter | PASS |
| `UI-163` | analytics | Analytics page includes priority filter | PASS |
| `UI-164` | analytics | Analytics department filter is populated | PASS |
| `UI-165` | analytics | Changing analytics range triggers a reload | PASS |
| `UI-166` | organization | Organization page renders without uncaught JavaScript errors | PASS |
| `UI-167` | organization | Organization page renders workspace name | PASS |
| `UI-168` | organization | Organization page provides overview tab | PASS |
| `UI-169` | organization | Organization page provides invitation tab for owner | PASS |
| `UI-170` | organization | Organization page provides structure tab | PASS |
| `UI-171` | organization | Organization page tab panel is labelled | PASS |
| `UI-172` | notifications | Notifications page renders actual notification title | PASS |
| `UI-173` | notifications | Notifications page exposes mark-all-read control | PASS |
| `UI-174` | notifications | Notifications page includes preference controls | PASS |
| `UI-175` | notifications | Notification links are same-origin | PASS |
| `UI-176` | settings | Settings page provides theme selector | PASS |
| `UI-177` | settings | Settings page provides password update form | PASS |
| `UI-178` | settings | Settings page provides workspace completion rule | PASS |
| `UI-179` | settings | Settings page includes explicit sign-out action | PASS |
| `UI-180` | profile | Profile page provides name edit form | PASS |
| `UI-181` | profile | Profile page provides photo upload form | PASS |
| `UI-182` | profile | Profile photo input accepts only supported formats | PASS |
| `UI-183` | login | Login page has required email and password fields | PASS |
| `UI-184` | signup | Signup page exposes owner and employee account choices | PASS |
| `UI-185` | signup | Signup page marks profile photo as required | PASS |
| `UI-186` | signup | Signup page includes legal consent checkbox | PASS |
| `UI-187` | dashboard | dashboard has no horizontal overflow at mobile width | PASS |
| `UI-188` | tasks | tasks has no horizontal overflow at mobile width | PASS |
| `UI-189` | team | team has no horizontal overflow at mobile width | PASS |
| `UI-190` | messages | messages has no horizontal overflow at mobile width | PASS |
| `UI-191` | reports | reports has no horizontal overflow at mobile width | PASS |
| `UI-192` | analytics | analytics has no horizontal overflow at mobile width | PASS |
| `UI-193` | organization | organization has no horizontal overflow at mobile width | PASS |
| `UI-194` | settings | settings has no horizontal overflow at mobile width | PASS |
| `UI-195` | dashboard | Buttons have accessible names | PASS |
| `UI-196` | tasks | Task filters have accessible labels | PASS |
| `UI-197` | team | Team table has semantic header cells | PASS |
| `UI-198` | messages | Messaging form controls have labels or accessible names | PASS |
| `UI-199` | dashboard | Reduced-motion preference suppresses page entrance animation | PASS |
| `UI-200` | dashboard | Motion CSS contains reduced-motion media query | PASS |
