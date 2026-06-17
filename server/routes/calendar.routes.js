import express from "express";
import { z } from "zod";
import { plannerPermission } from "./planner-permissions.js";

const eventSchema = z.object({
  title: z.string().trim().min(2).max(255),
  description: z.string().trim().max(4000).optional().default(""),
  event_type: z.string().trim().min(2).max(80).optional().default("General"),
  start_at: z.string().trim().min(8),
  end_at: z.string().trim().optional().nullable(),
  all_day: z.boolean().optional().default(false),
  timezone: z.string().trim().optional().default("Asia/Dubai"),
  assigned_user_id: z.coerce.number().int().positive().optional().nullable(),
  related_entity_type: z.string().trim().max(96).optional().nullable(),
  related_entity_id: z.coerce.number().int().positive().optional().nullable(),
  status: z.string().trim().max(60).optional().default("Scheduled"),
  location: z.string().trim().max(255).optional().nullable(),
  meeting_url: z.string().trim().max(1000).optional().nullable()
});

const patchEventSchema = eventSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one calendar field is required"
});

function handleError(res, error) {
  return res.status(error.status || 400).json({ error: error.message || "Planner calendar request failed" });
}

export function createCalendarRouter({ requireStaff, roleFromReq, calendarService }) {
  const router = express.Router();
  const canRead = plannerPermission(roleFromReq, "calendar.read");
  const canCreate = plannerPermission(roleFromReq, "calendar.create");
  const canUpdate = plannerPermission(roleFromReq, "calendar.update");
  const canDelete = plannerPermission(roleFromReq, "calendar.delete");

  router.get("/calendar", requireStaff, canRead, (req, res) => {
    res.json({ events: calendarService.listEvents(req, req.query || {}), event_mix: calendarService.eventTypeSummary(req) });
  });

  router.post("/calendar/events", requireStaff, canCreate, (req, res) => {
    try {
      res.status(201).json({ event: calendarService.createEvent(req, eventSchema.parse(req.body || {})) });
    } catch (error) {
      handleError(res, error);
    }
  });

  router.get("/calendar/events/:eventId", requireStaff, canRead, (req, res) => {
    const event = calendarService.getEvent(req.params.eventId);
    if (!event) return res.status(404).json({ error: "Calendar event not found" });
    res.json({ event });
  });

  router.patch("/calendar/events/:eventId", requireStaff, canUpdate, (req, res) => {
    try {
      const event = calendarService.patchEvent(req, req.params.eventId, patchEventSchema.parse(req.body || {}));
      if (!event) return res.status(404).json({ error: "Calendar event not found" });
      res.json({ event });
    } catch (error) {
      handleError(res, error);
    }
  });

  router.delete("/calendar/events/:eventId", requireStaff, canDelete, (req, res) => {
    try {
      const result = calendarService.deleteEvent(req, req.params.eventId);
      if (!result) return res.status(404).json({ error: "Calendar event not found" });
      res.json(result);
    } catch (error) {
      handleError(res, error);
    }
  });

  return router;
}
