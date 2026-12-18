# ConnectEach

ConnectEach is a full-stack professional networking and team collaboration platform where users can create profiles, connect with peers, share posts, collaborate in teams, polish bios with AI, and export resumes as PDFs.

---

## Tech Stack & Architecture

- **Frontend:** Next.js 15 (Pages Router, React 19, Redux Toolkit, Axios, Tailwind CSS v4)
- **Backend:** Node.js 22 (ES Modules), Express.js 4, Mongoose 8, Multer, Bcrypt, PDFKit, Sharp, Groq AI API
- **Database:** MongoDB 7 (local Docker container or MongoDB Atlas)
- **Cache / In-Memory Store:** Redis 7 (`redis` v4 client with reusable connection & TTL caching utilities)
- **Containerization:** Docker & Docker Compose (multi-stage Next.js standalone build, slim Node.js backend, internal bridge network, persistent volumes, health checks)

---

## Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (with Docker Compose v2+)
- Optional: A [Groq API Key](https://console.groq.com/) for AI bio polishing features
- Optional: A MongoDB Atlas URI if you prefer Atlas over the bundled local MongoDB container

---

## Environment Variables

Copy `.env.example` to `.env` in the project root:

```cmd
copy .env.example .env
```

| Variable | Default (Docker Compose) | Description |
| --- | --- | --- |
| `FRONTEND_PORT` | `3000` | Host port mapped to the Next.js frontend |
| `BACKEND_PORT` | `5000` | Host port mapped to the Express backend |
| `MONGO_PORT` | `27017` | Host port mapped to MongoDB |
| `ATLASDB_URL` | `mongodb://mongodb:27017/connecteach` | MongoDB connection string (supports local Docker MongoDB or MongoDB Atlas `mongodb+srv://...`) |
| `REDIS_URL` | `redis://redis:6379` | Redis connection URL on the internal Docker network |
| `REDIS_CACHE_TTL` | `300` | Default cache TTL in seconds for `backend/utils/cache.js` |
| `GROQ_API_KEY` | *(empty)* | API key for Groq AI routes (`/polish-bio`, etc.) |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed CORS origin(s), comma-separated |
| `NEXT_PUBLIC_API_URL` | `http://localhost:5000` | Browser-facing backend API URL (used outside Docker network) |
| `INTERNAL_API_URL` | `http://backend:5000` | Server-side/SSR backend API URL (used inside Docker network) |

> **Security Note:** Redis is intentionally **not** exposed on any host port in `docker-compose.yml`. It is reachable only by services inside the `connecteach-network` Docker bridge network.

---

## Docker Setup & Common Commands (`cmd`)

All commands below work directly in Windows Command Prompt (`cmd.exe`) or PowerShell from the repository root:

### 1. Build and start all services
```cmd
docker compose up --build -d
```

### 2. Start services (without rebuilding)
```cmd
docker compose up -d
```

### 3. Check container status and health checks
```cmd
docker compose ps
```

### 4. View logs (all services or a specific service)
```cmd
docker compose logs -f
docker compose logs -f backend
docker compose logs -f frontend
```

### 5. Verify backend, MongoDB, and Redis health
```cmd
curl http://localhost:5000/health
```
Expected response when healthy:
```json
{
  "status": "ok",
  "uptime": 12.34,
  "services": {
    "mongodb": "connected",
    "redis": "connected"
  }
}
```

### 6. Inspect Redis inside the Docker network
```cmd
docker compose exec redis redis-cli ping
```
Expected output: `PONG`

### 7. Stop all services (preserves volumes)
```cmd
docker compose down
```

### 8. Stop all services and remove persistent volumes (reset DB/cache)
```cmd
docker compose down -v
```

---

## Local Development (Without Docker)

### Backend
```cmd
cd backend
npm install
npm run dev
```

### Frontend
```cmd
cd frontend
npm install
npm run dev
```
