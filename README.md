# Risk Register

A web app for recording and reviewing construction project risks. Each entry includes a risk description, project, owner, likelihood, impact, status, and response plan. Likelihood and impact use a 1-5 scale. The register multiplies the two ratings and sorts by score.

## Run locally

Install Node.js 24 or later, then run this from the repository directory.

```sh
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The server creates `data/risks.sqlite` on first run. Set `PORT` to use another port or `RISK_DB` to choose a different database path.

## Run on a web server

Run the Node process as a service with a database path on persistent storage. The app binds to loopback by default. For shared use, put it behind an HTTPS reverse proxy that authenticates users and restricts access to the register. The starter has no built-in login. Keep the SQLite file outside any publicly served directory.
