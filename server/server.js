require("dotenv/config");

const express = require("express");
const cors = require("cors");
const postgres = require("postgres");

const app = express();
const port = process.env.PORT || 3000;

// FRONTEND_URL is optional. The old VITE_API_URL setting still works on the server.
const frontendOrigin = process.env.FRONTEND_URL || process.env.VITE_API_URL;
app.use(cors({ origin: frontendOrigin || false }));
app.use(express.json());

if (!process.env.PG_CONNECTION_STRING) {
  throw new Error("PG_CONNECTION_STRING is required");
}

const sql = postgres(process.env.PG_CONNECTION_STRING);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function normalizeToken(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new HttpError(400, "Username is required");
  }
  return value.trim().toLowerCase();
}

function readNumber(value, field, { integer = false, max = Infinity } = {}) {
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    (typeof value === "string" && value.trim() === "")
  ) {
    throw new HttpError(400, `${field} must be a valid number`);
  }

  const number = Number(value);
  if (
    !Number.isFinite(number) ||
    number < 0 ||
    number > max ||
    (integer && !Number.isSafeInteger(number))
  ) {
    throw new HttpError(400, `${field} must be a valid nonnegative number`);
  }
  return number;
}

function readWorkout(body = {}) {
  if (typeof body.workout_name !== "string" || !body.workout_name.trim()) {
    throw new HttpError(400, "Workout name is required");
  }

  if (typeof body.editing !== "boolean") {
    throw new HttpError(400, "editing must be a boolean");
  }

  return {
    id: readNumber(body.id, "id", { integer: true }),
    workout_name: body.workout_name.trim(),
    sets: readNumber(body.sets, "sets"),
    reps: readNumber(body.reps, "reps"),
    weight: readNumber(body.weight, "weight"),
    editing: body.editing,
    weekday_index: readNumber(body.weekday_index, "weekday_index", {
      integer: true,
      max: 6,
    }),
    user_token: normalizeToken(body.user_token),
    workout_index: readNumber(body.workout_index, "workout_index", {
      integer: true,
      max: 2147483647,
    }),
  };
}

// Centralized async error handling works with both Express 4 and Express 5.
function route(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (error instanceof HttpError) {
        return res.status(error.status).json({ error: error.message });
      }
      console.error(
        "Gorilya database request failed:",
        error.code || error.name,
      );
      return res.status(500).json({ error: "Database request failed" });
    }
  };
}

async function getWorkout(token) {
  const result = await sql`
    SELECT id, workout_name, sets, reps, weight, editing,
           weekday_index, workout_index
    FROM public.fitness_app
    WHERE user_token = ${token}
    ORDER BY weekday_index, workout_index, id
  `;

  return result.map((wo) => ({
    id: Number(wo.id),
    workout_name: wo.workout_name,
    sets: Number(wo.sets),
    reps: Number(wo.reps),
    weight: Number(wo.weight),
    editing: wo.editing === true,
    weekday_index: Number(wo.weekday_index),
    workout_index: Number(wo.workout_index),
  }));
}

app.get(
  "/list",
  route(async (req, res) => {
    const token = normalizeToken(req.query.token);
    res.json(await getWorkout(token));
  }),
);

async function insertWorkout(workout) {
  await sql`
    INSERT INTO public.fitness_app (
      id, workout_name, sets, reps, weight, editing,
      weekday_index, user_token, workout_index
    )
    VALUES (
      ${workout.id}, ${workout.workout_name}, ${workout.sets},
      ${workout.reps}, ${workout.weight}, ${workout.editing},
      ${workout.weekday_index}, ${workout.user_token},
      ${workout.workout_index}
    )
  `;
}

app.post(
  "/add",
  route(async (req, res) => {
    const workout = readWorkout(req.body);
    await insertWorkout(workout);
    res.status(201).json({ success: true });
  }),
);

async function updateWorkout(workout) {
  const rows = await sql`
    UPDATE public.fitness_app
    SET workout_name = ${workout.workout_name},
        sets = ${workout.sets},
        reps = ${workout.reps},
        weight = ${workout.weight},
        editing = ${workout.editing},
        weekday_index = ${workout.weekday_index},
        workout_index = ${workout.workout_index}
    WHERE id = ${workout.id}
      AND user_token = ${workout.user_token}
    RETURNING id
  `;

  if (rows.length === 0) {
    throw new HttpError(404, "Workout not found");
  }
}

app.post(
  "/update",
  route(async (req, res) => {
    await updateWorkout(readWorkout(req.body));
    res.json({ success: true });
  }),
);

async function reorderWorkouts(token, items) {
  const ids = items.map((item) => item.id);
  const workoutIndexes = items.map((item) => item.workout_index);

  await sql.begin(async (transaction) => {
    const updated = await transaction`
      UPDATE public.fitness_app AS workout
      SET workout_index = updates.workout_index
      FROM unnest(
        ${ids}::bigint[],
        ${workoutIndexes}::integer[]
      ) AS updates(id, workout_index)
      WHERE workout.id = updates.id
        AND workout.user_token = ${token}
      RETURNING workout.id
    `;

    // The transaction rolls back if any supplied row is missing or belongs
    // to a different username.
    if (updated.length !== ids.length) {
      throw new HttpError(404, "One or more workouts were not found");
    }
  });
}

app.post(
  "/reorder",
  route(async (req, res) => {
    const { user_token, items } = req.body || {};
    const token = normalizeToken(user_token);

    if (!Array.isArray(items) || items.length === 0) {
      throw new HttpError(400, "Invalid reorder request");
    }

    const validatedItems = items.map((item) => {
      if (!item || typeof item !== "object") {
        throw new HttpError(400, "Invalid reorder item");
      }

      return {
        id: readNumber(item.id, "id", { integer: true }),
        workout_index: readNumber(item.workout_index, "workout_index", {
          integer: true,
          max: 2147483647,
        }),
      };
    });

    if (
      new Set(validatedItems.map((item) => item.id)).size !==
      validatedItems.length
    ) {
      throw new HttpError(400, "Duplicate workout IDs");
    }

    await reorderWorkouts(token, validatedItems);
    res.json({ success: true });
  }),
);

async function deleteWorkout(id, token) {
  const rows = await sql`
    DELETE FROM public.fitness_app
    WHERE id = ${id} AND user_token = ${token}
    RETURNING id
  `;

  if (rows.length === 0) {
    throw new HttpError(404, "Workout not found");
  }
}

app.post(
  "/delete",
  route(async (req, res) => {
    const token = normalizeToken(req.body?.user_token);
    const id = readNumber(req.body?.id, "id", { integer: true });
    await deleteWorkout(id, token);
    res.json({ success: true });
  }),
);

app.listen(port, () => {
  console.log(`Gorilya API listening on port ${port}`);
});
