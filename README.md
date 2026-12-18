# Ace Vector

HR platform: hiring, onboarding, people, attendance and leave, with automations and a real cost dashboard. Built for in-house use first, multi-company from day one.

## Run the demo locally (free)

Needs Node.js 22+. No Docker, no paid services.

Open three terminals in this folder:

```powershell
npm run mongo        # local MongoDB on port 27019 (data in .data/)
```

```powershell
npm run seed         # once: sample company with 301 employees
npm run dev:server   # API on http://localhost:4000
```

```powershell
npm run dev:client   # web app on http://localhost:5174
```

Open http://localhost:5174 and pick any role on the sign-in page. Every demo account uses the password `demo1234`. Run `npm run seed` again any time to reset the demo.

## Things to try

1. **Hiring** (HR): open Senior React Developer and click a candidate to see how each point of the score was earned.
2. **Offer → onboarding** (Candidate: Sneha Reddy): accept the offer. A joining plan with tasks for HR, IT and the manager is created automatically, and she moves to the joiner portal.
3. **Activation** (HR → Onboarding): activate a joiner. They get an employee code, leave balances and the employee portal.
4. **Leave** (Employee → apply, Manager → approve): approval marks attendance as on leave automatically. Requests left for 48 hours are escalated to HR.
5. **Costs** (Company admin, Platform admin): cost per employee, split of server bills by usage, and a what-if for turning on Claude.

## AI assistant

Without a key it runs in demo mode: it searches the policies and shows what the answer would cost with Claude Opus 5.5. To use Claude, put an API key in `server/.env` (`ANTHROPIC_API_KEY=...`) and restart the server. The key stays on the server; it is never sent to the browser.
