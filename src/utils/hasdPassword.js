const bcrypt = require("bcryptjs");

//const password = "Chinmaya@shuttlex";
const password = "SuperAdmin@123";

bcrypt.hash(password, 10)
    .then(hash => {
        console.log(hash);
    });