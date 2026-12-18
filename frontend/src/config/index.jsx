import axios from "axios";

const isServer = typeof window === "undefined";

export const BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";

const SERVER_API_URL = process.env.INTERNAL_API_URL || BASE_URL;

const clientServer = axios.create({
  baseURL: isServer ? SERVER_API_URL : BASE_URL,
});

export default clientServer;
