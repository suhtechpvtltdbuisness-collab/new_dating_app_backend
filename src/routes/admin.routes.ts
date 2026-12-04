import { Router } from "express";
import {
  adminActivityHandler,
  adminBanUserHandler,
  adminChangePasswordHandler,
  adminDashboardHandler,
  adminDeleteUserHandler,
  adminDismissReportHandler,
  adminListMatchesHandler,
  adminListReportsHandler,
  adminListUsersHandler,
  adminLoginHandler,
  adminLogoutHandler,
  adminProfileHandler,
  adminResolveReportHandler,
  adminStatsHandler,
  adminUnbanUserHandler,
  adminUserDetailHandler,
  adminVerifyUserHandler,
} from "../controller/admin.controller";
import {
  adminCreatePlanHandler,
  adminDeletePlanHandler,
  adminListPlansHandler,
  adminTogglePlanHandler,
  adminUpdatePlanHandler,
} from "../controller/plan.controller";
import {
  adminApproveCommentHandler,
  adminCreateBlogHandler,
  adminDeleteBlogHandler,
  adminDeleteCommentHandler,
  adminGetBlogHandler,
  adminListBlogsHandler,
  adminListCommentsHandler,
  adminRejectCommentHandler,
  adminToggleBlogHandler,
  adminUpdateBlogHandler,
  adminUploadBlogCoverHandler,
} from "../controller/blog.controller";
import {
  adminUpdateSiteContentHandler,
  getSiteContentHandler,
} from "../controller/siteContent.controller";
import {
  adminGetCallSettingsHandler,
  adminUpdateCallSettingsHandler,
} from "../controller/call.controller";
import { adminListPaymentsHandler } from "../controller/payment.controller";
import { uploadAdminCover, uploadAny } from "../middlewares/upload";
import { authenticateAdmin } from "../middlewares/authenticateAdmin";

const adminRouter = Router();

adminRouter.post("/auth/login", adminLoginHandler);

adminRouter.use(authenticateAdmin);

adminRouter.post("/auth/logout", adminLogoutHandler);
adminRouter.get("/auth/me", adminProfileHandler);
adminRouter.put("/auth/password", adminChangePasswordHandler);

adminRouter.get("/stats", adminStatsHandler);
adminRouter.get("/dashboard", adminDashboardHandler);
adminRouter.get("/activity", adminActivityHandler);

adminRouter.get("/users", adminListUsersHandler);
adminRouter.get("/users/:id", adminUserDetailHandler);
adminRouter.post("/users/:id/ban", adminBanUserHandler);
adminRouter.post("/users/:id/unban", adminUnbanUserHandler);
adminRouter.post("/users/:id/verify", adminVerifyUserHandler);
adminRouter.delete("/users/:id", adminDeleteUserHandler);

adminRouter.get("/reports", adminListReportsHandler);
adminRouter.post("/reports/:id/resolve", adminResolveReportHandler);
adminRouter.post("/reports/:id/dismiss", adminDismissReportHandler);

adminRouter.get("/matches", adminListMatchesHandler);

adminRouter.get("/plans", adminListPlansHandler);
adminRouter.post("/plans", adminCreatePlanHandler);
adminRouter.put("/plans/:id", adminUpdatePlanHandler);
adminRouter.post("/plans/:id", adminUpdatePlanHandler);
adminRouter.post("/plans/:id/toggle", adminTogglePlanHandler);
adminRouter.delete("/plans/:id", adminDeletePlanHandler);

// Blog Posts
adminRouter.get("/blogs", adminListBlogsHandler);
adminRouter.post("/blogs", adminCreateBlogHandler);
adminRouter.post("/blogs/upload-cover", uploadAdminCover, adminUploadBlogCoverHandler);
adminRouter.get("/blogs/:id", adminGetBlogHandler);
adminRouter.put("/blogs/:id", adminUpdateBlogHandler);
adminRouter.post("/blogs/:id", adminUpdateBlogHandler);
adminRouter.post("/blogs/:id/toggle", adminToggleBlogHandler);
adminRouter.delete("/blogs/:id", adminDeleteBlogHandler);

// Blog Comments Moderation
adminRouter.get("/blogs-comments", adminListCommentsHandler);
adminRouter.post("/blogs-comments/:commentId/approve", adminApproveCommentHandler);
adminRouter.post("/blogs-comments/:commentId/reject", adminRejectCommentHandler);
adminRouter.delete("/blogs-comments/:commentId", adminDeleteCommentHandler);

// Website Content CMS
adminRouter.get("/website-content", getSiteContentHandler);
adminRouter.put("/website-content", adminUpdateSiteContentHandler);
adminRouter.post("/website-content", adminUpdateSiteContentHandler);

// Payment Transactions History
adminRouter.get("/payments", adminListPaymentsHandler);

// Voice & video calls (ZEGOCLOUD)
adminRouter.get("/call-settings", adminGetCallSettingsHandler);
adminRouter.put("/call-settings", adminUpdateCallSettingsHandler);

export default adminRouter;
