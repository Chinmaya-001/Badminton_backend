const pool = require("../config/database");
const { getPhotoSignedUrl } = require("../config/supabase");

const getLeaderboard = async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                id,
                name,
                gender,
                photo_url,
                rating,
                wins,
                losses,
                (wins + losses) AS matches_played,
                CASE
                    WHEN (wins + losses) = 0 THEN 0
                    ELSE ROUND((wins::numeric / (wins + losses)) * 100, 2)
                END AS win_percentage,
                ROW_NUMBER() OVER (
                    ORDER BY
                        rating DESC,
                        wins DESC,
                        losses ASC,
                        created_at ASC,
                        id ASC
                ) AS rank
             FROM players
             WHERE approval_status = 'APPROVED'
             ORDER BY rank ASC`
        );

        const rankings = await Promise.all(
            result.rows.map(
                async (player) => ({
                    rank: Number(player.rank),
                    id: player.id,
                    name: player.name,
                    gender: player.gender || null,
                    photoUrl: await getPhotoSignedUrl(player.photo_url),
                    rating: Number(player.rating),
                    wins: Number(player.wins),
                    losses: Number(player.losses),
                    matchesPlayed: Number(player.matches_played),
                    winPercentage: Number(player.win_percentage)
                })
            )
        );

        res.status(200).json({
            success: true,
            count: rankings.length,
            rankings
        });

    } catch (error) {
        console.error("Get leaderboard error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to get leaderboard"
        });
    }
};

const getPlayerRanking = async (req, res) => {
    try {
        const playerId = req.params.playerId || req.params.id;

        if (!playerId || isNaN(playerId)) {
            return res.status(400).json({
                success: false,
                message: "Valid player ID is required"
            });
        }

        const result = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    name,
                    gender,
                    photo_url,
                    rating,
                    wins,
                    losses,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM players
                WHERE approval_status = 'APPROVED'
            )
            SELECT * FROM ranked_players WHERE id = $1`,
            [playerId]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Player not found or not approved"
            });
        }

        const player = result.rows[0];

        const matchesPlayed = Number(player.wins) + Number(player.losses);

        const winPercentage =
            matchesPlayed === 0
                ? 0
                : Number(((Number(player.wins) / matchesPlayed) * 100).toFixed(2));

        const photoUrl = await getPhotoSignedUrl(player.photo_url);

        res.status(200).json({
            success: true,
            rank: Number(player.rank),
            player: {
                id: player.id,
                name: player.name,
                gender: player.gender || null,
                photoUrl,
                rank: Number(player.rank),
                rating: Number(player.rating),
                wins: Number(player.wins),
                losses: Number(player.losses),
                matchesPlayed,
                winPercentage
            }
        });

    } catch (error) {
        console.error("Get player ranking error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to get player ranking"
        });
    }
};

const getPlayerRank = async (req, res) => {
    try {
        const id = req.params.playerId || req.params.id;

        if (!id || isNaN(id)) {
            return res.status(400).json({
                success: false,
                message: "Valid player ID is required"
            });
        }

        const rankResult = await pool.query(
            `WITH ranked_players AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        ORDER BY
                            rating DESC,
                            wins DESC,
                            losses ASC,
                            created_at ASC,
                            id ASC
                    ) AS rank
                FROM players
                WHERE approval_status = 'APPROVED'
            )
            SELECT rank FROM ranked_players WHERE id = $1`,
            [id]
        );

        if (rankResult.rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Player not found or not approved"
            });
        }

        res.status(200).json({
            success: true,
            playerId: Number(id),
            rank: Number(rankResult.rows[0].rank)
        });

    } catch (error) {
        console.error("Get player rank error:", error);
        res.status(500).json({
            success: false,
            message: "Failed to get player rank"
        });
    }

};


const getClubLeaderboard = async (req, res) => {

    try {
        let clubId;

        if (req.user.role === "SUPER_ADMIN") {
            clubId = req.query.clubId;

            if (!clubId || !/^\d+$/.test(String(clubId)) || Number(clubId) <= 0) {
                return res.status(400).json({
                    success: false,
                    message: "Valid clubId is required for Super Admin"
                });
            }
        } else {
            clubId = req.user.clubId;

            if (!clubId) {
                return res.status(403).json({
                    success: false,
                    message: "No club assignment found"
                });
            }
        }

        const result = await pool.query(
            `SELECT
                id,
                name,
                gender,
                photo_url,
                rating,
                wins,
                losses,
                (wins + losses) AS matches_played,
                CASE
                    WHEN (wins + losses) = 0 THEN 0
                    ELSE ROUND(
                        (wins::numeric / (wins + losses)) * 100,
                        2
                    )
                END AS win_percentage,
                ROW_NUMBER() OVER (
                    ORDER BY
                        rating DESC,
                        wins DESC,
                        losses ASC,
                        created_at ASC,
                        id ASC
                ) AS rank
             FROM players
             WHERE approval_status = 'APPROVED'
               AND club_id = $1
             ORDER BY rank ASC`,
            [clubId]
        );

        const rankings = await Promise.all(
            result.rows.map(async (player) => ({
                rank: Number(player.rank),
                id: player.id,
                name: player.name,
                gender: player.gender || null,
                photoUrl: await getPhotoSignedUrl(player.photo_url),
                rating: Number(player.rating),
                wins: Number(player.wins),
                losses: Number(player.losses),
                matchesPlayed: Number(player.matches_played),
                winPercentage: Number(player.win_percentage)
            }))
        );

        res.status(200).json({
            success: true,
            clubId: Number(clubId),
            count: rankings.length,
            rankings
        });

    } catch (error) {
        console.error("Get club leaderboard error:", error);

        res.status(500).json({
            success: false,
            message: "Failed to get club leaderboard"
        });
    }
};


module.exports = {
    getLeaderboard,
    getPlayerRanking,
    getPlayerRank,
    getClubLeaderboard
};