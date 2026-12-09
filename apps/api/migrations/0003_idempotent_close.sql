-- The request that closed the day. A retry of that same request (the answer
-- was lost, or Cloudflare cut the Worker after the write) gets the closing it
-- already made instead of "already closed".
ALTER TABLE cash_days ADD COLUMN closing_request_id TEXT;
