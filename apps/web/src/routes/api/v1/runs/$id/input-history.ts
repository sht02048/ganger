import { createFileRoute } from "@tanstack/react-router";
import { serveV1InputHistory } from "../../../../../server/v1-http";

export const Route = createFileRoute("/api/v1/runs/$id/input-history")({
  server: {
    handlers: {
      GET: ({ request, params }) => serveV1InputHistory(request, params.id),
    },
  },
});
