# BiteSpeed Identity Reconciliation API

This repository contains the backend service for the **Identity Reconciliation** assignment from BiteSpeed. The goal is to link different orders with varying emails and phone numbers to the same customer identity.

## Tech Stack
- **Node.js & Express**: API web server
- **TypeScript**: Static typing
- **Prisma**: ORM for database interaction
- **SQLite**: Underlying relational database (configured for easy local setup, can be trivially migrated to PostgreSQL)

## Setup Instructions

### 1. Install Dependencies
```bash
npm install
```

### 2. Database Initialization
The project uses Prisma with SQLite for simplicity in local testing. Run the following command to create the local `dev.db` database file and push the schema.

```bash
npx prisma db push
```

### 3. Start the Server

**Development Mode (Hot Reloading)**:
```bash
npm run dev
```

**Production Mode (Compiled JS)**:
```bash
npm run build
npm start
```

## API Testing
The service exposes a single endpoint:
`POST /identify`

### Example Scenarios

#### 1. Create a New Primary Contact
```bash
curl -X POST http://localhost:3000/identify -H "Content-Type: application/json" -d '{"email": "lorraine@hillvalley.edu", "phoneNumber": "123456"}'
```

#### 2. Create a Linked Secondary Contact (New Information)
If the same customer uses a new email but the same phone number:
```bash
curl -X POST http://localhost:3000/identify -H "Content-Type: application/json" -d '{"email": "mcfly@hillvalley.edu", "phoneNumber": "123456"}'
```

#### 3. Merge Two Independent Primary Contacts
If a new order comes in bridging two previously separated accounts:
```bash
curl -X POST http://localhost:3000/identify -H "Content-Type: application/json" -d '{"email": "mcfly@hillvalley.edu", "phoneNumber": "71152"}'
```

## How to reset the database
If you need to start fresh for testing, you can delete the `prisma/dev.db` file and re-run `npx prisma db push` to generate an empty database table.
