import express, { Request, Response } from "express";
import { identify } from "./identify";

const app = express();
app.use(express.json());

app.post("/identify", (req: Request, res: Response) => {
  try {
    const { email, phoneNumber } = req.body;

    if (!email && !phoneNumber) {
      return res.status(400).json({ error: "email or phoneNumber required" });
    }

    const result = identify({ email, phoneNumber });
    return res.status(200).json(result);
  } catch (err: any) {
    console.error(err);
    return res.status(500).json({ error: "Internal server error" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Bitespeed Identity Service running on port ${PORT}`);
});