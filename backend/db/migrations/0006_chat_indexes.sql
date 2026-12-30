-- Chat: a partial index for the price offers that are still open. Sending a newer offer, accepting or
-- declining one locks "the pending offers of this chat" (backend/src/ops/offers.ts); most chats have none,
-- so these lookups stay tiny however long the chat is.
create index if not exists messages_pending_offers_idx
  on app.messages (thread_id, id)
  where kind = 'price_offer' and (price_offer ->> 'status') = 'pending';
