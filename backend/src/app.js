import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { CORS_ORIGIN, IS_LOCAL } from "./constants.js";
import { verifyUser } from "./middlewares/auth.middleware.js";
import { notFound, errorHandler } from "./middlewares/error.middleware.js";

import userRouter from "./routes/user.route.js";
import boardRouter from "./routes/board.route.js";
import bundleRouter from "./routes/bundle.route.js";
import needRouter from "./routes/need.route.js";
import claimRouter from "./routes/claim.route.js";
import notificationRouter from "./routes/notification.route.js";
import placeRouter from "./routes/place.route.js";
import demoRouter from "./routes/demo.route.js";
import authRouter from "./routes/auth.route.js";
import statsRouter from "./routes/stats.route.js";

const app = express();

app.disable("x-powered-by");
app.use(helmet());
app.use(cors({ origin: CORS_ORIGIN }));
app.use(express.json({ limit: "16kb" }));
if (IS_LOCAL) app.use(morgan("dev"));

app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

// Local testing only: register / login and get a token. On AWS, Cognito does this.
if (IS_LOCAL) app.use("/api/v1/auth", authRouter);

// Public impact numbers (counts only). Also public in serverless.yml, without the Cognito authorizer.
app.use("/api/v1/stats", statsRouter);

app.use("/api/v1", verifyUser);
app.use("/api/v1/me", userRouter);
app.use("/api/v1", boardRouter);
app.use("/api/v1/bundles", bundleRouter);
app.use("/api/v1/needs", needRouter);
app.use("/api/v1/claims", claimRouter);
app.use("/api/v1/notifications", notificationRouter);
app.use("/api/v1/places", placeRouter);
app.use("/api/v1/demo", demoRouter);

app.use(notFound);
app.use(errorHandler);

export { app };