import { Router } from "express";
import { battlePassState, claimBattlePassReward, rewardProfile } from "./battlepass.js";
import { noStore, rateLimit, requireAuth } from "./security.js";
import { asString, route } from "./validate.js";

export default function rewardRoutes(): Router {
  const router = Router();

  router.get(
    "/battlepass",
    requireAuth,
    route(async (req, res) => {
      const state = await battlePassState(req.auth!.id, req.auth!.accountId);
      noStore(res);
      res.json(state);
    }, "battlepass")
  );

  router.post(
    "/battlepass/claim",
    rateLimit({ windowMs: 60 * 1000, max: 60 }),
    requireAuth,
    route(async (req, res) => {
      const rewardId = asString(req.body.rewardId, "rewardId", 256);
      const result = await claimBattlePassReward(req.auth!.id, req.auth!.accountId, rewardId);
      noStore(res);
      res.status(result.duplicate ? 200 : 201).json(result);
    }, "battlepass-claim")
  );

  router.get(
    "/rewards/me",
    requireAuth,
    route(async (req, res) => {
      noStore(res);
      res.json(await rewardProfile(req.auth!.id, req.auth!.accountId));
    }, "reward-me")
  );

  return router;
}
