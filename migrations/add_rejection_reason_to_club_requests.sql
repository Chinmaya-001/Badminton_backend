ALTER TABLE public.club_requests
    ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
