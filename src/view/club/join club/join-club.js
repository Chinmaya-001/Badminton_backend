    // Implement this endpoint in your Node.js backend.
    const API_URL = "/api/club-requests";

    const form = document.getElementById("clubRequestForm");
    const submitBtn = document.getElementById("submitBtn");
    const formMessage = document.getElementById("formMessage");

    form.addEventListener("submit", async (event) => {

        event.preventDefault();

        const formData = new FormData(form);

        const requestData = {

            clubName: formData.get("clubName").trim(),
            clubType: formData.get("clubType"),
            clubEmail: formData.get("clubEmail").trim(),
            courtCount: Number(formData.get("courtCount")),
            playerCount: Number(formData.get("playerCount")),
            description: formData.get("description").trim(),
            website: formData.get("website").trim(),

            address: formData.get("address").trim(),
            city: formData.get("city").trim(),
            state: formData.get("state").trim(),
            postalCode: formData.get("postalCode").trim(),
            country: formData.get("country").trim(),

            adminName: formData.get("adminName").trim(),
            adminEmail: formData.get("adminEmail").trim(),
            adminPhone: formData.get("adminPhone").trim(),
            designation: formData.get("designation"),

            message: formData.get("message").trim(),
            agreement: formData.has("agreement")

        };

        formMessage.hidden = true;
        submitBtn.disabled = true;

        submitBtn.innerHTML = `
            <i class="fa-solid fa-spinner fa-spin"></i>
            Submitting Request...
        `;

        try {

            const response = await fetch(API_URL, {

                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify(requestData)

            });

            const data = await response.json();

            if (!response.ok || data.success !== true) {

                throw new Error(
                    data.message || "Unable to submit club request."
                );

            }

            formMessage.className = "message success";

            formMessage.textContent =
                "Your club request has been submitted successfully. Our team will contact you after reviewing your application.";

            formMessage.hidden = false;

            form.reset();

        } catch (error) {

            formMessage.className = "message error";

            formMessage.textContent =
                error.message || "Something went wrong. Please try again.";

            formMessage.hidden = false;

        } finally {

            submitBtn.disabled = false;

            submitBtn.innerHTML = `
                <i class="fa-solid fa-paper-plane"></i>
                Submit Club Request
            `;

        }

    });

