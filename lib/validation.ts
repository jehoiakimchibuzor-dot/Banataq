import { z } from "zod";

// Zod's strict .uuid() rejects the nil-style fixed UUIDs used by the demo
// seed (e.g. 00000000-0000-0000-0000-000000000001). Postgres accepts them,
// so validate the shape instead of the version/variant nibbles.
export const uuidString = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "Invalid UUID",
  );
