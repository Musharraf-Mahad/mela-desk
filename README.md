# MelaDesk — Customer Support Ticket Management System
 <p align="center">
  <img src="https://api.iconify.design/lucide/headphones.svg?color=%232563EB" width="30" height="30" alt="MelaDesk headphones icon" />
</p>

MelaDesk is a web-based customer support ticket management system that helps organizations manage customer inquiries, service requests, and technical issues efficiently.

It provides a centralized platform where customers can submit and track tickets, support agents can manage and resolve requests, and administrators can oversee users and system activities.

## Features

- Secure authentication and role-based access
- Customer ticket creation and tracking
- Ticket assignment, priorities, comments, and internal notes
- Customer, agent, department-head, executive, and admin workspaces
- Department and user management
- Customer satisfaction ratings and reports
- Company profile and logo settings
- Knowledge base and notifications
- English and Amharic support
- Responsive interface and audit logs

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express, TypeScript |
| Database | MySQL 8.4, Prisma ORM |
| Validation | Zod |
| Testing | Vitest, Playwright |
| Infrastructure | Docker Compose, Nginx |

## Project Structure

```text
mela-desk/
├── backend/     # Express API, Prisma schema, migrations, tests
├── frontend/    # React application
├── docs/        # Project and API documentation
├── e2e/         # End-to-end tests
└── docker-compose.yml
```

## Getting Started

**Requirements:** Node.js 22+, npm, and MySQL 8.4. Docker Desktop is optional.

1. Clone the repository:

   ```bash
   git clone https://github.com/Musharraf-Mahad/mela-desk.git
   cd mela-desk
   ```

2. Install dependencies:

   ```bash
   npm install
   cd backend && npm install
   cd ../frontend && npm install
   ```

3. Configure the backend environment and MySQL connection, then apply the Prisma migrations:

   ```bash
   cd backend
   npm run db:deploy
   ```

4. Start the backend and frontend in separate terminals:

   ```bash
   # backend/
   npm run dev
   ```

   ```bash
   # frontend/
   npm run dev
   ```

The frontend runs at `http://localhost:5173`; the backend runs at `http://localhost:5000`.

### Run with Docker

From the project root:

```bash
docker compose up -d --build
```

Stop the services with `docker compose down`.

## Testing

Run these commands from the project root:

```bash
npm run test:backend
npm run test:frontend
npm run lint:frontend
npm run test:e2e
```

## Security

MelaDesk includes:

- Argon2id password hashing.
- HttpOnly session cookies.
- Role-based authorization.
- Server-side input validation.
- Ticket ownership and permission checks.
- Protected administrator operations.
- Audit logging.
- Secure environment-based configuration.


## Project Information

| Detail | Description |
|---|---|
| Project | MelaDesk |
| Type | Customer Support Ticket Management System |
| Frontend | React + TypeScript |
| Backend | Node.js + Express |
| Database | MySQL |
| ORM | Prisma |
| Deployment | Docker Compose |

---

**MelaDesk — Making Customer Support Organized, Trackable, and Efficient.**
