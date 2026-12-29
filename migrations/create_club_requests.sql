CREATE TABLE IF NOT EXISTS public.club_requests (
    id SERIAL PRIMARY KEY,

    club_name VARCHAR(150) NOT NULL,
    club_type VARCHAR(30) NOT NULL CHECK (
        club_type IN (
            'BADMINTON_CLUB',
            'ACADEMY',
            'STADIUM',
            'INSTITUTION',
            'PRIVATE_COURT',
            'OTHER'
        )
    ),
    club_email VARCHAR(255),
    court_count INTEGER NOT NULL CHECK (court_count >= 1),
    player_count INTEGER NOT NULL CHECK (player_count >= 0),
    description TEXT,
    website VARCHAR(500),

    address TEXT NOT NULL,
    city VARCHAR(100) NOT NULL,
    state VARCHAR(100) NOT NULL,
    postal_code VARCHAR(20) NOT NULL,
    country VARCHAR(100) NOT NULL DEFAULT 'India',

    admin_name VARCHAR(150) NOT NULL,
    admin_email VARCHAR(255) NOT NULL,
    admin_phone VARCHAR(30) NOT NULL,
    designation VARCHAR(30) NOT NULL CHECK (
        designation IN (
            'OWNER',
            'MANAGER',
            'ADMINISTRATOR',
            'COACH',
            'SECRETARY',
            'OTHER'
        )
    ),

    message TEXT,
    agreement BOOLEAN NOT NULL DEFAULT FALSE CHECK (agreement = TRUE),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (
        status IN ('PENDING', 'REVIEWED', 'APPROVED', 'REJECTED')
    ),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_club_requests_status
    ON public.club_requests(status);

CREATE INDEX IF NOT EXISTS idx_club_requests_admin_email
    ON public.club_requests(admin_email);
