-- Reset all users' payout PINs so every user sets their own 4-digit PIN on first use.
UPDATE "users" SET "payout_pin_hash" = NULL;
