import { useState, useEffect, useRef } from "react";
import {
  closestCenter,
  DndContext,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import gorilyaLogo from "./assets/gorilya.png";
import RestTimer from "./RestTimer";
// import "./App.css";

const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function normalizeToken(value) {
  return value.trim().toLowerCase();
}

function compareWorkoutOrder(a, b) {
  return a.workout_index - b.workout_index || a.id - b.id;
}

function isValidNumber(value) {
  return (
    value !== "" &&
    value !== null &&
    value !== undefined &&
    String(value).trim() !== "" &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0
  );
}

// The same normalized username is used in every write request.
async function postWorkout(endpoint, payload, username) {
  const response = await fetch(`${API_URL}/${endpoint}`, {
    method: "POST",
    mode: "cors",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...payload,
      user_token: normalizeToken(username),
    }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${response.status})`);
  }

  return response;
}

function ShowErrorOrSuccessMessage({ message }) {
  return (
    <span id="successAndErrorMessage" role="status">
      {message}
    </span>
  );
}

function EditWorkout({
  workout,
  draft,
  updateDraft,
  saveWorkout,
  deleteWorkout,
  disabled,
}) {
  return (
    <li>
      <input
        id="workout-name-input"
        type="text"
        onChange={(e) =>
          updateDraft(workout.id, "workout_name", e.target.value)
        }
        className="li-info li-workout-name"
        value={draft?.workout_name ?? workout.workout_name}
        disabled={disabled}
      />
      <input
        type="number"
        min="0"
        step="any"
        onChange={(e) => updateDraft(workout.id, "sets", e.target.value)}
        className="li-info"
        value={draft?.sets ?? workout.sets}
        disabled={disabled}
      />
      <input
        type="number"
        min="0"
        step="any"
        onChange={(e) => updateDraft(workout.id, "reps", e.target.value)}
        className="li-info"
        value={draft?.reps ?? workout.reps}
        disabled={disabled}
      />
      <input
        type="number"
        min="0"
        step="any"
        onChange={(e) => updateDraft(workout.id, "weight", e.target.value)}
        className="li-info"
        value={draft?.weight ?? workout.weight}
        disabled={disabled}
      />
      <button
        className="saveAndDeleteButton"
        disabled={disabled}
        onClick={() => deleteWorkout(workout.id)}
        aria-label={`Delete ${workout.workout_name}`}
      >
        ❌
      </button>
      <button
        className="saveAndDeleteButton"
        disabled={disabled}
        onClick={() => saveWorkout(workout.id)}
        aria-label={`Save ${workout.workout_name}`}
      >
        ✅
      </button>
    </li>
  );
}

function ShowProgram({ wo, editWorkout, disabled }) {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: wo.id, disabled });

  return (
    <div
      className="workout-div"
      ref={setNodeRef}
      style={{
        transform: transform
          ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
          : undefined,
        transition,
      }}
    >
      <button
        type="button"
        className="saveAndDeleteButton drag-handle"
        aria-label="Drag to reorder"
        disabled={disabled}
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      <span className="workout-title">{wo.workout_name}</span>
      <span className="workout-title">{wo.sets}</span>
      <span className="workout-title">{wo.reps}</span>
      <span className="workout-title">{wo.weight}</span>
      <button
        className="edit-button"
        disabled={disabled}
        onClick={() => editWorkout(wo.id)}
      >
        Edit
      </button>
    </div>
  );
}

function App() {
  const [newWorkout, setNewWorkout] = useState("");
  const [newReps, setNewReps] = useState("");
  const [newSets, setNewSets] = useState("");
  const [newWeight, setNewWeight] = useState("");
  const [workouts, setWorkouts] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [successAndErrorMessage, setSuccessAndErrorMessage] = useState("");

  const [userToken, setUserToken] = useState("");
  const [isLoadingWorkouts, setIsLoadingWorkouts] = useState(false);
  const [workoutLoadError, setWorkoutLoadError] = useState("");
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [isMutating, setIsMutating] = useState(false);
  const usernameInputRef = useRef(null);
  const mutationPendingRef = useRef(false);

  const normalizedToken = normalizeToken(userToken);
  const [weekdayIndex, setWeekdayIndex] = useState(new Date().getDay());
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
  );

  const currentDayWorkouts = workouts
    .filter((wo) => wo.weekday_index === weekdayIndex && !wo.editing)
    .sort(compareWorkoutOrder);

  const editingWorkouts = workouts
    .filter((wo) => wo.editing)
    .sort(compareWorkoutOrder);

  const hasUsername = normalizedToken !== "";
  const hasLoadedWorkouts =
    hasUsername &&
    !isLoadingWorkouts &&
    !workoutLoadError &&
    workouts.length > 0;
  const actionsDisabled = isLoadingWorkouts || isMutating || !!workoutLoadError;

  const runMutation = async (action) => {
    if (mutationPendingRef.current || isLoadingWorkouts || workoutLoadError) {
      return;
    }

    mutationPendingRef.current = true;
    setIsMutating(true);

    try {
      await action();
    } catch (error) {
      setSuccessAndErrorMessage(error.message || "Workout request failed");
    } finally {
      mutationPendingRef.current = false;
      setIsMutating(false);
    }
  };

  const updateDraft = (id, field, value) => {
    setDrafts((currentDrafts) => ({
      ...currentDrafts,
      [id]: {
        ...currentDrafts[id],
        [field]: value,
      },
    }));
  };

  const clearDrafts = (ids) => {
    setDrafts((currentDrafts) => {
      const remainingDrafts = { ...currentDrafts };
      ids.forEach((id) => delete remainingDrafts[id]);
      return remainingDrafts;
    });
  };

  const getNextWorkoutIndex = () =>
    workouts
      .filter((wo) => wo.weekday_index === weekdayIndex)
      .reduce((max, wo) => Math.max(max, Number(wo.workout_index) || 0), 0) + 1;

  // Editing is temporary React state, not a database write.
  const editWorkout = (id) => {
    setWorkouts((currentWorkouts) =>
      currentWorkouts.map((wo) =>
        wo.id === id ? { ...wo, editing: true } : wo,
      ),
    );
  };

  const editAll = () => {
    setWorkouts((currentWorkouts) =>
      currentWorkouts.map((wo) =>
        wo.weekday_index === weekdayIndex ? { ...wo, editing: true } : wo,
      ),
    );
  };

  const updatedWorkout = (workout, assignedWorkoutIndex) => {
    const updated = {
      ...workout,
      ...drafts[workout.id],
      weekday_index: weekdayIndex,
      workout_index:
        assignedWorkoutIndex ??
        (workout.weekday_index !== weekdayIndex
          ? getNextWorkoutIndex()
          : workout.workout_index),
      editing: false,
    };

    if (
      typeof updated.workout_name !== "string" ||
      !updated.workout_name.trim() ||
      !isValidNumber(updated.sets) ||
      !isValidNumber(updated.reps) ||
      !isValidNumber(updated.weight)
    ) {
      throw new Error("Enter a workout name and valid sets, reps, and weight.");
    }

    return {
      ...updated,
      workout_name: updated.workout_name.trim(),
      sets: Number(updated.sets),
      reps: Number(updated.reps),
      weight: Number(updated.weight),
    };
  };

  // "editing" is local UI state. An unchanged workout needs no API request.
  const hasWorkoutChanged = (original, updated) =>
    original.workout_name !== updated.workout_name ||
    Number(original.sets) !== updated.sets ||
    Number(original.reps) !== updated.reps ||
    Number(original.weight) !== updated.weight ||
    original.weekday_index !== updated.weekday_index ||
    original.workout_index !== updated.workout_index;

  const replaceWorkoutRows = (rows) => {
    const byId = new Map(rows.map((workout) => [workout.id, workout]));
    setWorkouts((currentWorkouts) =>
      currentWorkouts.map((wo) => byId.get(wo.id) ?? wo),
    );
  };

  const saveWorkout = (id) =>
    runMutation(async () => {
      const original = workouts.find((wo) => wo.id === id);
      if (!original) throw new Error("Workout not found");

      // Validate first, then return the edited row to the workout list instantly.
      const updated = updatedWorkout(original);
      replaceWorkoutRows([updated]);

      if (!hasWorkoutChanged(original, updated)) {
        clearDrafts([id]);
        setSuccessAndErrorMessage("Workout unchanged");
        return;
      }

      setSuccessAndErrorMessage("Saving workout...");
      try {
        await postWorkout("update", updated, normalizedToken);
        clearDrafts([id]);
        setSuccessAndErrorMessage("Workout updated");
      } catch (error) {
        // Restore the edit form and keep its draft if the request fails.
        replaceWorkoutRows([original]);
        throw new Error(
          `Save failed. Your edit was restored. ${error.message}`,
        );
      }
    });

  const handleSaveAll = () =>
    runMutation(async () => {
      let nextWorkoutIndex = getNextWorkoutIndex();
      const prepared = [];
      let invalidCount = 0;

      for (const original of editingWorkouts) {
        try {
          // Workouts moved to another day need distinct positions.
          const assignedIndex =
            original.weekday_index !== weekdayIndex
              ? nextWorkoutIndex++
              : original.workout_index;
          const updated = updatedWorkout(original, assignedIndex);
          prepared.push({ original, updated });
        } catch {
          // Invalid drafts remain visible for correction.
          invalidCount++;
        }
      }

      if (prepared.length === 0) {
        setSuccessAndErrorMessage(
          "No workouts saved. Check the workout name, sets, reps, and weight.",
        );
        return;
      }

      // Optimistically close valid edit forms in one render.
      replaceWorkoutRows(prepared.map(({ updated }) => updated));
      setSuccessAndErrorMessage("Saving workouts...");

      const results = await Promise.allSettled(
        prepared.map(async ({ original, updated }) => {
          if (hasWorkoutChanged(original, updated)) {
            await postWorkout("update", updated, normalizedToken);
          }
          return updated;
        }),
      );

      const savedIds = [];
      const failedRows = [];
      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          savedIds.push(result.value.id);
        } else {
          failedRows.push(prepared[index].original);
        }
      });

      // Retain failed drafts, while keeping successful saves in the program.
      if (failedRows.length > 0) replaceWorkoutRows(failedRows);
      clearDrafts(savedIds);

      const failures = invalidCount + failedRows.length;
      setSuccessAndErrorMessage(
        failures === 0
          ? "All workouts saved"
          : `${failures} workout${failures === 1 ? "" : "s"} not saved. Review the remaining edits.`,
      );
    });

  const removeDeletedWorkouts = (ids) => {
    const deletedIds = new Set(ids);
    setWorkouts((currentWorkouts) =>
      currentWorkouts.filter((wo) => !deletedIds.has(wo.id)),
    );
    clearDrafts(ids);
  };

  const deleteWorkout = (id) =>
    runMutation(async () => {
      await postWorkout("delete", { id }, normalizedToken);
      removeDeletedWorkouts([id]);
      setSuccessAndErrorMessage("Workout deleted");
    });

  const handleDeleteAll = () =>
    runMutation(async () => {
      const results = await Promise.allSettled(
        editingWorkouts.map(async (wo) => {
          await postWorkout("delete", { id: wo.id }, normalizedToken);
          return wo.id;
        }),
      );

      const deletedIds = results
        .filter((result) => result.status === "fulfilled")
        .map((result) => result.value);
      removeDeletedWorkouts(deletedIds);

      const failures = results.length - deletedIds.length;
      setSuccessAndErrorMessage(
        failures === 0
          ? "All workouts deleted"
          : `${failures} workout${failures === 1 ? "" : "s"} failed to delete`,
      );
    });

  const handleDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;

    const oldIndex = currentDayWorkouts.findIndex((wo) => wo.id === active.id);
    const newIndex = currentDayWorkouts.findIndex((wo) => wo.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const reorderedWorkouts = arrayMove(currentDayWorkouts, oldIndex, newIndex);
    const changedItems = reorderedWorkouts
      .map((wo, index) => ({ id: wo.id, workout_index: index }))
      .filter(
        (item, index) =>
          item.workout_index !== Number(reorderedWorkouts[index].workout_index),
      );

    if (changedItems.length === 0) return;

    return runMutation(async () => {
      const previousWorkouts = workouts;
      const updatedIndexes = new Map(
        reorderedWorkouts.map((wo, index) => [wo.id, index]),
      );

      setWorkouts((currentWorkouts) =>
        currentWorkouts.map((wo) =>
          updatedIndexes.has(wo.id)
            ? { ...wo, workout_index: updatedIndexes.get(wo.id) }
            : wo,
        ),
      );

      try {
        await postWorkout("reorder", { items: changedItems }, normalizedToken);
        setSuccessAndErrorMessage("Workout order updated");
      } catch (error) {
        setWorkouts(previousWorkouts);
        throw error;
      }
    });
  };

  const isButtonDisabled =
    !newWorkout.trim() ||
    !isValidNumber(newSets) ||
    !isValidNumber(newReps) ||
    !isValidNumber(newWeight);

  const handleAddWorkout = () => {
    if (!hasUsername) {
      usernameInputRef.current?.focus();
      setSuccessAndErrorMessage("Enter your name first.");
      return;
    }

    if (isButtonDisabled) return;

    return runMutation(async () => {
      let id;
      do {
        id = Math.floor(Math.random() * 1000000000);
      } while (workouts.some((wo) => wo.id === id));

      const workoutToAdd = {
        id,
        workout_name: newWorkout.trim(),
        sets: Number(newSets),
        reps: Number(newReps),
        weight: Number(newWeight),
        editing: false,
        weekday_index: weekdayIndex,
        workout_index: getNextWorkoutIndex(),
      };

      // Only display the new row after the server confirms the INSERT.
      await postWorkout("add", workoutToAdd, normalizedToken);
      setWorkouts((currentWorkouts) => [...currentWorkouts, workoutToAdd]);
      setNewWorkout("");
      setNewReps("");
      setNewWeight("");
      setNewSets("");
      setSuccessAndErrorMessage("Workout successfully added");
    });
  };

  useEffect(() => {
    if (!successAndErrorMessage || isMutating) return;
    const timeoutID = setTimeout(() => setSuccessAndErrorMessage(""), 3000);
    return () => clearTimeout(timeoutID);
  }, [successAndErrorMessage, isMutating]);

  useEffect(() => {
    const controller = new AbortController();
    let ignore = false;

    if (!normalizedToken) {
      setIsLoadingWorkouts(false);
      setWorkoutLoadError("");
      setWorkouts([]);
      return () => controller.abort();
    }

    setIsLoadingWorkouts(true);
    setWorkoutLoadError("");

    const loadWorkouts = async () => {
      // Debounce username input before querying the server.
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (ignore) return;

      for (let attempt = 0; attempt < 3; attempt += 1) {
        let timeoutId;
        const requestController = new AbortController();
        const abortRequest = () => requestController.abort();
        controller.signal.addEventListener("abort", abortRequest, {
          once: true,
        });

        try {
          const timeout = new Promise((_, reject) => {
            timeoutId = setTimeout(() => {
              requestController.abort();
              reject(new Error("Request timed out"));
            }, 8000);
          });

          const request = fetch(
            `${API_URL}/list?token=${encodeURIComponent(normalizedToken)}`,
            { signal: requestController.signal },
          ).then(async (response) => {
            if (!response.ok) {
              throw new Error(`Request failed with status ${response.status}`);
            }

            const data = await response.json();
            if (!Array.isArray(data)) {
              throw new Error("Invalid workout response");
            }
            return data;
          });

          const data = await Promise.race([request, timeout]);

          if (!ignore) {
            // Old rows marked as editing still appear when the app loads.
            setWorkouts(data.map((wo) => ({ ...wo, editing: false })));
            setDrafts({});
            setIsLoadingWorkouts(false);
          }
          return;
        } catch {
          if (ignore || controller.signal.aborted) return;

          if (attempt < 2) {
            await new Promise((resolve) =>
              setTimeout(resolve, 300 * (attempt + 1)),
            );
            if (ignore) return;
          } else {
            setWorkouts([]);
            setIsLoadingWorkouts(false);
            setWorkoutLoadError("Unable to load workouts.");
          }
        } finally {
          clearTimeout(timeoutId);
          controller.signal.removeEventListener("abort", abortRequest);
        }
      }
    };

    loadWorkouts();

    return () => {
      ignore = true;
      controller.abort();
    };
  }, [normalizedToken, lookupAttempt]);

  const handleUsernameChange = (e) => {
    const value = e.target.value;
    if (normalizeToken(value) !== normalizedToken) {
      setWorkouts([]);
      setDrafts({});
      setWorkoutLoadError("");
      setIsLoadingWorkouts(normalizeToken(value) !== "");
      setSuccessAndErrorMessage("");
    }
    setUserToken(value);
  };

  return (
    <main>
      <div className="app-header">
        <img src={gorilyaLogo} alt="Gorilya Fitness Tracker" />

        <div id="username-div">
          <p id="username-p">User Name:</p>
          <input
            ref={usernameInputRef}
            value={userToken}
            autoFocus={!hasUsername}
            disabled={isMutating}
            onChange={handleUsernameChange}
          />
        </div>
      </div>

      <div>
        {isLoadingWorkouts ? (
          <h3
            className="workout-checker glow-text"
            role="status"
            aria-live="polite"
          >
            Loading workouts
            <span className="loading-dot" aria-hidden="true">
              .
            </span>
            <span className="loading-dot" aria-hidden="true">
              .
            </span>
            <span className="loading-dot" aria-hidden="true">
              .
            </span>
          </h3>
        ) : workoutLoadError ? (
          <div className="empty-state">
            <h3>Couldn't load your workouts</h3>
            <p>Check your connection and try again.</p>
            <button
              type="button"
              onClick={() => setLookupAttempt((attempt) => attempt + 1)}
            >
              Retry
            </button>
          </div>
        ) : !hasUsername ? (
          <div className="empty-state">
            <h3 className="workout-checker glow-text">Let's Get Started</h3>
            <p>
              Enter your name above to load your workouts, or pick a new one to
              start your own log.
            </p>
          </div>
        ) : currentDayWorkouts.length > 0 ||
          editingWorkouts.some((wo) => wo.weekday_index === weekdayIndex) ? (
          <h3 className="workout-checker glow-text">LET'S GO!!!</h3>
        ) : (
          <div className="empty-state">
            <h3>Nothing planned for {WEEKDAYS[weekdayIndex]}</h3>
            <p>Tap Add Workout to log your first exercise.</p>
          </div>
        )}
      </div>

      <div className="add-workout-section">
        <h3 id="add-workout-title">Add Workout</h3>
        <div className="workout-container">
          <span>Workout Name:</span>
          <input
            value={newWorkout}
            id="workout-input"
            disabled={isMutating}
            onChange={(e) => setNewWorkout(e.target.value)}
          />

          <span>Sets:</span>
          <input
            value={newSets}
            type="number"
            min="0"
            step="any"
            id="sets-input"
            disabled={isMutating}
            onChange={(e) => setNewSets(e.target.value)}
          />

          <span>Reps:</span>
          <input
            value={newReps}
            id="reps-input"
            type="number"
            min="0"
            step="any"
            disabled={isMutating}
            onChange={(e) => setNewReps(e.target.value)}
          />

          <span>Weight:</span>
          <input
            value={newWeight}
            id="weight-input"
            type="number"
            min="0"
            step="any"
            disabled={isMutating}
            onChange={(e) => setNewWeight(e.target.value)}
          />
        </div>
        <ShowErrorOrSuccessMessage message={successAndErrorMessage} />
        <button
          id="add-workout-button"
          className={isButtonDisabled || actionsDisabled ? "disabled" : ""}
          disabled={actionsDisabled || (isButtonDisabled && hasUsername)}
          onClick={handleAddWorkout}
        >
          Add Workout
        </button>
      </div>

      {hasLoadedWorkouts && (
        <div className="authenticated-content">
          <div className="workout-day">
            <h2 id="day-of-week-h2">Day of Week:</h2>
            <span id="day-of-week">
              <h2>{WEEKDAYS[weekdayIndex]}</h2>
            </span>
          </div>
          <div id="workout-section">
            <div id="workout-heading">
              <span aria-hidden="true" />
              <span className="workout-title-heading">Workout</span>
              <span className="workout-title-heading">Sets</span>
              <span className="workout-title-heading">Reps</span>
              <span className="workout-title-heading">Weights</span>
              <button
                className="edit-all-button"
                disabled={actionsDisabled || currentDayWorkouts.length === 0}
                onClick={editAll}
              >
                Edit All
              </button>
            </div>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={currentDayWorkouts.map((wo) => wo.id)}
                strategy={verticalListSortingStrategy}
              >
                <ul id="workoutplan-container">
                  {currentDayWorkouts.map((wo) => (
                    <ShowProgram
                      wo={wo}
                      key={wo.id}
                      editWorkout={editWorkout}
                      disabled={actionsDisabled}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          </div>

          {workouts.length > 0 && <RestTimer />}

          <div id="change-day-button-div">
            <div className="day-navigation-buttons">
              <button
                className="change-day-button"
                disabled={isMutating}
                onClick={() => setWeekdayIndex((current) => (current + 6) % 7)}
              >
                Previous Day
              </button>
              <button
                className="change-day-button"
                disabled={isMutating}
                onClick={() => setWeekdayIndex((current) => (current + 1) % 7)}
              >
                Next Day
              </button>
            </div>
          </div>

          <div id="edit-workout-container">
            <h3>Edit Workout</h3>
            <ul>
              {editingWorkouts.map((workout) => (
                <EditWorkout
                  workout={workout}
                  key={workout.id}
                  draft={drafts[workout.id]}
                  updateDraft={updateDraft}
                  saveWorkout={saveWorkout}
                  deleteWorkout={deleteWorkout}
                  disabled={actionsDisabled}
                />
              ))}
            </ul>

            <div className="edit-workout-actions">
              <button
                className="save-all-button"
                hidden={editingWorkouts.length === 0}
                disabled={actionsDisabled}
                onClick={handleSaveAll}
              >
                Save All Workouts
              </button>
              <button
                className="save-all-button"
                hidden={editingWorkouts.length === 0}
                disabled={actionsDisabled}
                onClick={handleDeleteAll}
              >
                Delete All Workouts
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default App;
