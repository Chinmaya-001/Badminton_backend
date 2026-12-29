// Confirm this endpoint against your deployed backend.
const API_URL =
    "https://badminton-backend-47ut.onrender.com/api/ranking";

const rankingTable = document.getElementById("rankingTable");
const searchPlayer = document.getElementById("searchPlayer");
const clubFilter = document.getElementById("clubFilter");
const rankingStatus = document.getElementById("rankingStatus");
const rankingTitle = document.getElementById("rankingTitle");

let currentPage = 1;

const playersPerPage = 6;

// Sample players used when the API is unavailable.

let players = [
    {
        name: "Arjun Mehta",
        club: "Smash Arena",
        rating: 1842,
        wins: 38,
        losses: 9
    },
    {
        name: "Priya Nair",
        club: "Ace Badminton Club",
        rating: 1816,
        wins: 36,
        losses: 11
    },
    {
        name: "Aditya Sen",
        club: "Court One",
        rating: 1793,
        wins: 34,
        losses: 12
    },
    {
        name: "Ananya Rao",
        club: "Ace Badminton Club",
        rating: 1764,
        wins: 32,
        losses: 13
    },
    {
        name: "Rohan Das",
        club: "Smash Arena",
        rating: 1741,
        wins: 29,
        losses: 14
    },
    {
        name: "Kavya Menon",
        club: "Court One",
        rating: 1719,
        wins: 30,
        losses: 17
    },
    {
        name: "Vivaan Shah",
        club: "Ace Badminton Club",
        rating: 1695,
        wins: 28,
        losses: 17
    },
    {
        name: "Sara Thomas",
        club: "Smash Arena",
        rating: 1678,
        wins: 27,
        losses: 18
    }
];

// Fetch rankings from backend

async function fetchRankings() {

    const controller = new AbortController();

    const timeout = setTimeout(() => {
        controller.abort();
    }, 30000);

    try {

        const response = await fetch(API_URL, {
            signal: controller.signal
        });

        if (!response.ok) {
            throw new Error("Failed to fetch rankings");
        }

        const data = await response.json();

        const result =
            data.rankings ||
            data.players ||
            data.ranking ||
            data.leaderboard ||
            data.data ||
            data;

        if (!Array.isArray(result)) {
            throw new Error("Invalid API response");
        }

        const updatedPlayers = result.map(player => {

            const name =
                player.name ||
                player.playerName ||
                player.player_name;

            if (!name || !Number.isFinite(Number(player.rating))) {
                throw new Error("Invalid player data");
            }

            return {
                name: String(name),

                club:
                    player.clubName ||
                    player.club_name ||
                    player.club?.name ||
                    (player.clubId
                        ? "Club " + player.clubId
                        : ""),

                rating: Number(player.rating),
                wins: Number(player.wins ?? 0),
                losses: Number(player.losses ?? 0),
                rank: Number(player.rank) || null
            };
        });

        players = updatedPlayers;

        rankingStatus.textContent = "ShuttleX rankings";

        currentPage = 1;

        loadClubs();
        displayRankings();

    } catch (error) {

        console.error("Ranking API error:", error);

        rankingStatus.textContent = "Sample rankings";

    } finally {

        clearTimeout(timeout);

    }
}

// Populate club dropdown

function loadClubs() {

    const clubs = [
        ...new Set(
            players.map(player => player.club).filter(Boolean)
        )
    ];

    clubFilter.replaceChildren(
        new Option("Global", "")
    );

    clubs.forEach(club => {

        const option = document.createElement("option");

        option.value = club;
        option.textContent = club;

        clubFilter.appendChild(option);

    });

    clubFilter.hidden = clubs.length === 0;
}

// Prevent HTML injection from API data

function escapeHTML(value) {

    const element = document.createElement("div");

    element.textContent = String(value);

    return element.innerHTML;
}

// Display player rankings

function displayRankings() {

    const searchText = searchPlayer.value
        .toLowerCase()
        .trim();

    const selectedClub = clubFilter.value;

    let filteredPlayers = [...players];

    if (selectedClub) {

        filteredPlayers = filteredPlayers.filter(
            player => player.club === selectedClub
        );

    }

    rankingTitle.textContent =
        selectedClub || "Global Leaderboard";

    filteredPlayers.sort((a, b) => {

        if (a.rank && b.rank) {
            return a.rank - b.rank;
        }

        return (
            b.rating - a.rating ||
            b.wins - a.wins ||
            a.losses - b.losses
        );
    });

    // Assign ranks before searching to preserve positions.

    filteredPlayers = filteredPlayers.map((player, index) => ({
        ...player,
        position: selectedClub
            ? index + 1
            : player.rank || index + 1
    }));

    filteredPlayers = filteredPlayers.filter(player =>
        player.name.toLowerCase().includes(searchText)
    );

    const totalPlayers = filteredPlayers.length;

    const totalPages = Math.max(
        1,
        Math.ceil(totalPlayers / playersPerPage)
    );

    currentPage = Math.min(currentPage, totalPages);

    const start = (currentPage - 1) * playersPerPage;

    const end = Math.min(
        start + playersPerPage,
        totalPlayers
    );

    const pagePlayers = filteredPlayers.slice(start, end);

    rankingTable.innerHTML = "";

    if (pagePlayers.length === 0) {

        rankingTable.innerHTML = `
            <tr>
                <td colspan="6" style="padding:40px;">
                    No players found
                </td>
            </tr>
        `;

    }

    pagePlayers.forEach(player => {

        const totalMatches = player.wins + player.losses;

        const winRate = totalMatches > 0
            ? Math.round((player.wins / totalMatches) * 100)
            : 0;

        const initials = player.name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map(word => word.charAt(0))
            .join("")
            .toUpperCase();

        let rankClass = "";

        if (player.position === 1) {
            rankClass = "gold";
        } else if (player.position === 2) {
            rankClass = "silver";
        } else if (player.position === 3) {
            rankClass = "bronze";
        }

        const row = document.createElement("tr");

        row.innerHTML = `

            <td>
                <span class="rank-number ${rankClass}">
                    ${player.position}
                </span>
            </td>

            <td>
                <div class="player">

                    <div class="avatar">
                        ${escapeHTML(initials)}
                    </div>

                    <div>
                        <h4>${escapeHTML(player.name)}</h4>
                        <small>${escapeHTML(player.club)}</small>
                    </div>

                </div>
            </td>

            <td class="desktop-only">
                ${player.wins}
            </td>

            <td class="desktop-only">
                ${player.losses}
            </td>

            <td class="desktop-only">
                ${winRate}%
            </td>

            <td class="rating">
                ${player.rating.toLocaleString("en-IN")}
            </td>

        `;

        rankingTable.appendChild(row);

    });

    document.getElementById("pageInfo").textContent =
        totalPlayers === 0
            ? "0 players"
            : `${start + 1}–${end} of ${totalPlayers} players`;

    document.getElementById("previousBtn").disabled =
        currentPage === 1;

    document.getElementById("nextBtn").disabled =
        currentPage >= totalPages;
}

// Search functionality

searchPlayer.addEventListener("input", () => {

    currentPage = 1;
    displayRankings();

});

// Club filter

clubFilter.addEventListener("change", () => {

    currentPage = 1;
    displayRankings();

});

// Pagination

document.getElementById("previousBtn")
    .addEventListener("click", () => {

        if (currentPage > 1) {
            currentPage--;
            displayRankings();
        }

    });

document.getElementById("nextBtn")
    .addEventListener("click", () => {

        currentPage++;
        displayRankings();

    });

// Application preview

const previews = {

    rating: `

        <h3>Rating Progress</h3>

        <div class="mobile-card">

            <p>Current Rating</p>

            <div class="mobile-rating">
                1,842
                <span class="green">+24 pts</span>
            </div>

            <svg class="mobile-chart"
                 viewBox="0 0 250 120"
                 role="img"
                 aria-label="Sample rating progression">

                <defs>
                    <linearGradient id="chartGradient"
                                    x1="0%" y1="0%"
                                    x2="0%" y2="100%">

                        <stop offset="0%"
                              stop-color="#acff42"
                              stop-opacity="0.35"/>

                        <stop offset="100%"
                              stop-color="#acff42"
                              stop-opacity="0"/>

                    </linearGradient>
                </defs>

                <path d="M0 25 H250 M0 55 H250 M0 85 H250"
                      stroke="#ffffff20"
                      stroke-dasharray="4 4"/>

                <path d="M3 100 L30 80 L57 90 L84 60
                         L111 68 L138 40 L165 54
                         L192 27 L219 39 L247 8
                         L247 120 L3 120 Z"
                      fill="url(#chartGradient)"/>

                <polyline
                    points="3,100 30,80 57,90 84,60
                            111,68 138,40 165,54
                            192,27 219,39 247,8"
                    fill="none"
                    stroke="#acff42"
                    stroke-width="3"
                    stroke-linejoin="round"/>

                <circle cx="247" cy="8" r="4"
                        fill="#acff42"/>

            </svg>

            <div class="mobile-stats">

                <div>
                    <small>Rank</small>
                    <strong>#1</strong>
                </div>

                <div>
                    <small>Wins</small>
                    <strong>38</strong>
                </div>

                <div>
                    <small>Win Rate</small>
                    <strong>81%</strong>
                </div>

            </div>

        </div>

        <div class="mobile-card">

            <h4>Last Match</h4>
            <p>vs Rohan Das</p>

            <strong class="green">
                Won 2–1 | +24 pts
            </strong>

        </div>
    `,

    live: `

        <h3>Live Matches</h3>

        <div class="mobile-card">

            <h4 class="green">● LIVE</h4>

            <p>Singles | Court 2 | Set 3</p>

            <div class="match-row">
                <span>Arjun Mehta</span>
                <strong>18</strong>
            </div>

            <div class="match-row">
                <span>Aditya Sen</span>
                <strong>16</strong>
            </div>

            <div class="mobile-stats">

                <div>
                    <small>Set 1</small>
                    <strong>21–17</strong>
                </div>

                <div>
                    <small>Set 2</small>
                    <strong>19–21</strong>
                </div>

                <div>
                    <small>Set 3</small>
                    <strong>18–16</strong>
                </div>

            </div>

        </div>

        <div class="mobile-card">

            <h4>Upcoming Match</h4>

            <p>Arjun & Kavya vs Priya & Kabir</p>

            <strong class="green">5:30 PM</strong>

            <p>Smash Arena | Court 1</p>

        </div>

    `,

    history: `

        <h3>Match History</h3>

        <div class="mobile-card">

            <h4>Singles</h4>

            <p>vs Rohan Das</p>

            <strong class="green">Won | +24 pts</strong>

            <p>21–17, 18–21, 21–16</p>

        </div>

        <div class="mobile-card">

            <h4>Doubles</h4>

            <p>Arjun & Priya vs Aditya & Kavya</p>

            <strong class="loss">Lost | −12 pts</strong>

            <p>18–21, 19–21</p>

        </div>

        <div class="mobile-card">

            <h4>Singles</h4>

            <p>vs Kabir Singh</p>

            <strong class="green">Won | +18 pts</strong>

            <p>21–14, 21–19</p>

        </div>

    `
};

function changeFeature(feature) {

    document.getElementById("phoneContent").innerHTML =
        previews[feature];

    document.querySelectorAll(".feature-item")
        .forEach(item => {

            const selected = item.dataset.feature === feature;

            item.classList.toggle("selected", selected);

            item.setAttribute("aria-pressed", selected);

        });
}

document.querySelectorAll("[data-feature]")
    .forEach(item => {

        item.addEventListener("click", () => {

            changeFeature(item.dataset.feature);

            if (
                window.innerWidth <= 768 &&
                item.classList.contains("feature-item")
            ) {
                document.querySelector(".phone-container")
                    .scrollIntoView({
                        behavior: "smooth",
                        block: "center"
                    });
            }

        });

    });

// Mobile navigation

const menuBtn = document.getElementById("menuBtn");
const navLinks = document.getElementById("navLinks");

menuBtn.addEventListener("click", () => {

    const opened = navLinks.classList.toggle("show");

    menuBtn.setAttribute("aria-expanded", opened);

    menuBtn.innerHTML = opened
        ? '<i class="fa-solid fa-xmark"></i>'
        : '<i class="fa-solid fa-bars"></i>';

});

document.querySelectorAll(".nav-links a")
    .forEach(link => {

        link.addEventListener("click", () => {

            navLinks.classList.remove("show");

            menuBtn.setAttribute("aria-expanded", "false");

            menuBtn.innerHTML =
                '<i class="fa-solid fa-bars"></i>';

        });

    });

// Active navigation section

window.addEventListener("scroll", () => {

    const sections = document.querySelectorAll("section[id]");

    let currentSection = "home";

    sections.forEach(section => {

        if (window.scrollY >= section.offsetTop - 150) {
            currentSection = section.id;
        }

    });

    document.querySelectorAll(".nav-links a")
        .forEach(link => {

            link.classList.toggle(
                "active",
                link.getAttribute("href") === "#" + currentSection
            );

        });

});

// Initialize website

loadClubs();
displayRankings();
changeFeature("rating");
fetchRankings();