const bcrypt = require("bcryptjs");

//const password = "Chinmaya@shuttlex";
const password = "Bunty@909000";

bcrypt.hash(password, 10)
    .then(hash => {
        console.log(hash);
    });