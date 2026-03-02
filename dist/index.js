"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const identify_1 = require("./identify");
const app = (0, express_1.default)();
app.use(express_1.default.json());
app.post("/identify", (req, res) => {
    try {
        const { email, phoneNumber } = req.body;
        if (!email && !phoneNumber) {
            return res.status(400).json({ error: "email or phoneNumber required" });
        }
        const result = (0, identify_1.identify)({ email, phoneNumber });
        return res.status(200).json(result);
    }
    catch (err) {
        console.error(err);
        return res.status(500).json({ error: "Internal server error" });
    }
});
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Bitespeed Identity Service running on port ${PORT}`);
});
