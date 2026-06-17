import express from "express";
import { z } from "zod";
import { plannerPermission } from "./planner-permissions.js";

const participantSchema = z.object({
  user_id: z.coerce.number().int().positive().optional().nullable(),
  candidate_id: z.coerce.number().int().positive().optional().nullable(),
  participant_name: z.string().trim().min(1).max(255),
  email: z.string().trim().email().optional().or(z.literal("")).nullable(),
  role: z.string().trim().max(80).optional().default("Participant"),
  status: z.string().trim().max(60).optional().default("Invited")
});

const meetingSchema = z.object({
  title: z.string().trim().min(2).max(255),
  meeting_type: z.string().trim().min(2).max(80).optional().default("Recruitment sync"),
  start_at: z.string().trim().min(8),
  end_at: z.string().trim().optional().nullable(),
  duration_minutes: z.coerce.number().int().min(15).max(240).optional(),
  timezone: z.string().trim().optional().default("Asia/Dubai"),
  organizer_user_id: z.coerce.number().int().positive().optional().nullable(),
  candidate_id: z.coerce.number().int().positive().optional().nullable(),
  requisition_id: z.coerce.number().int().positive().optional().nullable(),
  application_id: z.coerce.number().int().positive().optional().nullable(),
  location: z.string().trim().max(255).optional().nullable(),
  mode: z.string().trim().max(40).optional().nullable(),
  meeting_url: z.string().trim().max(1000).optional().nullable(),
  agenda: z.string().trim().max(4000).optional().default(""),
  status: z.string().trim().max(60).optional().default("Scheduled"),
  provider_mode: z.string().trim().max(60).optional().default("local"),
  external_event_id: z.string().trim().max(255).optional().nullable(),
  participants: z.array(participantSchema).max(20).optional().default([])
});

const patchMeetingSchema = meetingSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: "At least one meeting field is required"
});

const rescheduleSchema = z.object({
  start_at: z.string().trim().min(8),
  end_at: z.string().trim().optional().nullable(),
  duration_minutes: z.coerce.number().int().min(15).max(240).optional(),
  timezone: z.string().trim().optional()
});

function handleError(res, error) {
  return res.status(error.status || 400).json({ error: error.message || "Planner meeting request failed" });
}

export function createMeetingsRouter({ requireStaff, roleFromReq, meetingService }) {
  const router = express.Router();
  const canRead = plannerPermission(roleFromReq, "meeting.read");
  const canCreate = plannerPermission(roleFromReq, "meeting.create");
  const canUpdate = plannerPermission(roleFromReq, "meeting.update");
  const canCancel = plannerPermission(roleFromReq, "meeting.cancel");
  const canComplete = plannerPermission(roleFromReq, "meeting.complete");

  router.get("/meetings/availability", requireStaff, canRead, (req, res) => {
    res.json(meetingService.availability(req.query || {}));
  });

  router.get("/meetings", requireStaff, canRead, (req, res) => {
    res.json({ meetings: meetingService.listMeetings(req.query || {}) });
  });

  router.post("/meetings", requireStaff, canCreate, (req, res) => {
    try {
      res.status(201).json({ meeting: meetingService.createMeeting(req, meetingSchema.parse(req.body || {})) });
    } catch (error) {
      handleError(res, error);
    }
  });

  router.get("/meetings/:meetingId", requireStaff, canRead, (req, res) => {
    const meeting = meetingService.getMeeting(req.params.meetingId);
    if (!meeting) return res.status(404).json({ error: "Meeting not found" });
    res.json({ meeting });
  });

  router.patch("/meetings/:meetingId", requireStaff, canUpdate, (req, res) => {
    try {
      const meeting = meetingService.patchMeeting(req, req.params.meetingId, patchMeetingSchema.parse(req.body || {}));
      if (!meeting) return res.status(404).json({ error: "Meeting not found" });
      res.json({ meeting });
    } catch (error) {
      handleError(res, error);
    }
  });

  router.post("/meetings/:meetingId/reschedule", requireStaff, canUpdate, (req, res) => {
    try {
      const meeting = meetingService.rescheduleMeeting(req, req.params.meetingId, rescheduleSchema.parse(req.body || {}));
      if (!meeting) return res.status(404).json({ error: "Meeting not found" });
      res.json({ meeting });
    } catch (error) {
      handleError(res, error);
    }
  });

  router.post("/meetings/:meetingId/cancel", requireStaff, canCancel, (req, res) => {
    const meeting = meetingService.cancelMeeting(req, req.params.meetingId);
    if (!meeting) return res.status(404).json({ error: "Meeting not found" });
    res.json({ meeting });
  });

  router.post("/meetings/:meetingId/complete", requireStaff, canComplete, (req, res) => {
    const meeting = meetingService.completeMeeting(req, req.params.meetingId);
    if (!meeting) return res.status(404).json({ error: "Meeting not found" });
    res.json({ meeting });
  });

  return router;
}
