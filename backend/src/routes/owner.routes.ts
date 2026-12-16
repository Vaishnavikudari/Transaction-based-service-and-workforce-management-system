import { Router } from "express";
import { authenticateToken, authorizeRoles } from "../middleware/auth.middleware";
import ownerPublicRoutes from "./ownerPublic.routes";
import ownerAccountRoutes from "./ownerAccount.routes";
import ownerWorkersRoutes from "./ownerWorkers.routes";
import ownerBookingsRoutes from "./ownerBookings.routes";

const router = Router();

// Public onboarding & authentication endpoints
router.use(ownerPublicRoutes);

// Enforce JWT + SERVICE_OWNER role across all protected enterprise routes
router.use(authenticateToken);
router.use(authorizeRoles("SERVICE_OWNER"));

router.use(ownerAccountRoutes);
router.use(ownerWorkersRoutes);
router.use(ownerBookingsRoutes);

export default router;
