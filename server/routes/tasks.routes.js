import express from "express";
import { z } from "zod";
import { plannerPermission } from "./planner-permissions.js";

const taskSchema = z.object({
  title: z.string().trim().min(2).max(255),
  description: z.string().trim().max(4000).optional().default(""),
  task_type: z.string().trim().min(2).max(80).optional().default("General"),
  priority: z.enum(["Critical", "High", "Normal", "Medium", "Low"]).optional().default("Normal"),
  status: z.enum(["Not started", "Open", "In progress", "In Progress", "Blocked", "Completed", "Done", "Cancelled", "Overdue"]).optional().default("Not started"),
  assigned_user_id: z.coerce.number().int().positive().optional().nullable(),
  due_at: z.string().trim().optional().nullable(),
  related_entity_type: z.string().trim().max(96).optional().nullable(),
  related_entity_id: z.coerce.number().int().positive().optional().nullable(),
  reminder_config: z.record(z.string(), z.any()).optional().default({})
});

const patchTaskSchema = taskSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one task field is required"
});

function handleError(res, error) {
  return res.status(error.status || 400).json({ error: error.message || "Planner task request failed" });
}

export function createTasksRouter({ requireStaff, roleFromReq, taskService }) {
  const router = express.Router();
  const canRead = plannerPermission(roleFromReq, "task.read");
  const canTask = plannerPermission(roleFromReq, "task.complete");
  const canCreate = plannerPermission(roleFromReq, "task.create");
  const canUpdate = plannerPermission(roleFromReq, "task.update");
  const canDelete = plannerPermission(roleFromReq, "task.delete");

  router.get("/tasks/summary", requireStaff, canRead, (_req, res) => {
    res.json({ summary: taskService.summary() });
  });

  router.get("/tasks", requireStaff, canRead, (req, res) => {
    res.json({ tasks: taskService.listTasks({ ...(req.query || {}), actor_user_id: req.auth?.user_id }), summary: taskService.summary() });
  });

  router.post("/tasks", requireStaff, canCreate, (req, res) => {
    try {
      res.status(201).json({ task: taskService.createTask(req, taskSchema.parse(req.body || {})) });
    } catch (error) {
      handleError(res, error);
    }
  });

  router.get("/tasks/:taskId", requireStaff, canRead, (req, res) => {
    const task = taskService.getTask(req.params.taskId);
    if (!task) return res.status(404).json({ error: "Task not found" });
    res.json({ task });
  });

  router.patch("/tasks/:taskId", requireStaff, canUpdate, (req, res) => {
    try {
      const task = taskService.patchTask(req, req.params.taskId, patchTaskSchema.parse(req.body || {}));
      if (!task) return res.status(404).json({ error: "Task not found" });
      res.json({ task });
    } catch (error) {
      handleError(res, error);
    }
  });

  router.post("/tasks/:taskId/complete", requireStaff, canTask, (req, res) => {
    const task = taskService.completeTask(req, req.params.taskId);
    if (!task) return res.status(404).json({ error: "Task not found" });
    res.json({ task });
  });

  router.post("/tasks/:taskId/reopen", requireStaff, canTask, (req, res) => {
    const task = taskService.reopenTask(req, req.params.taskId);
    if (!task) return res.status(404).json({ error: "Task not found" });
    res.json({ task });
  });

  router.delete("/tasks/:taskId", requireStaff, canDelete, (req, res) => {
    const result = taskService.deleteTask(req, req.params.taskId);
    if (!result) return res.status(404).json({ error: "Task not found" });
    res.json(result);
  });

  return router;
}
