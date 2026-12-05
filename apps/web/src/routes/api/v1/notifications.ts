import { createFileRoute } from "@tanstack/react-router";
import { serveV1NotificationOverview } from "../../../server/v1-http";

export const Route = createFileRoute("/api/v1/notifications")({
  server: {
    handlers: {
      GET: ({ request }) => serveV1NotificationOverview(request),
    },
  },
});
