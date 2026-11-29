import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const envPath = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envPath)) dotenv.config({ path: envPath });

const nextConfig = {};
export default nextConfig;
