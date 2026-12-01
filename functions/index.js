const crypto = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { getAuth } = require("firebase-admin/auth");
const { logger } = require("firebase-functions");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const {
  getInventoryApprovalNotification,
  getMovementApprovalNotification,
  getNewInventoryAssigneeIds,
  getProjectApprovalNotification,
} = require("./notification-routing");

initializeApp();

const db = getFirestore();
const auth = getAuth();
const messaging = getMessaging();
const pushTokens = db.collection("pushTokens");

function getTokenHash(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function requireAuthenticatedUser(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Faça login para gerenciar notificações.");
  }
  return request.auth;
}

exports.registerPushToken = onCall(async (request) => {
  const authenticatedUser = requireAuthenticatedUser(request);
  const token = request.data?.token;
  const email = authenticatedUser.token.email;

  if (typeof token !== "string" || token.length < 20 || token.length > 4096) {
    throw new HttpsError("invalid-argument", "Token de notificações inválido.");
  }
  if (typeof email !== "string" || !email.includes("@")) {
    throw new HttpsError(
      "failed-precondition",
      "A conta autenticada precisa ter um endereço de e-mail.",
    );
  }

  await pushTokens.doc(getTokenHash(token)).set({
    uid: authenticatedUser.uid,
    email: email.toLowerCase(),
    token,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return { registered: true };
});

exports.unregisterPushToken = onCall(async (request) => {
  const authenticatedUser = requireAuthenticatedUser(request);
  const token = request.data?.token;

  if (typeof token !== "string" || token.length < 20 || token.length > 4096) {
    throw new HttpsError("invalid-argument", "Token de notificações inválido.");
  }

  const tokenRef = pushTokens.doc(getTokenHash(token));
  const tokenSnapshot = await tokenRef.get();
  if (tokenSnapshot.exists && tokenSnapshot.get("uid") === authenticatedUser.uid) {
    await tokenRef.delete();
  }

  return { unregistered: true };
});

async function getUserEmailsByIds(userIds) {
  const uniqueIds = [...new Set(userIds.map(String).filter(Boolean))];
  const emails = await Promise.all(
    uniqueIds.map(async (userId) => {
      const userDoc = await db.collection("users").doc(userId).get();
      if (userDoc.exists && typeof userDoc.get("email") === "string") {
        return userDoc.get("email").toLowerCase();
      }

      try {
        const authUser = await auth.getUser(userId);
        return authUser.email?.toLowerCase() ?? null;
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "auth/user-not-found"
        ) {
          return null;
        }
        throw error;
      }
    }),
  );
  return emails.filter(Boolean);
}

async function getUserEmailsByRoles(roles) {
  const users = await db
    .collection("users")
    .where("role", "in", roles)
    .get();
  return users.docs
    .map((userDoc) => userDoc.get("email"))
    .filter((email) => typeof email === "string")
    .map((email) => email.toLowerCase());
}

async function getUserEmailsByResponsible({ email, name }) {
  if (typeof email === "string" && email.includes("@")) {
    return [email.toLowerCase()];
  }
  if (typeof name !== "string" || !name) return [];

  const users = await db
    .collection("users")
    .where("name", "==", name)
    .get();
  return users.docs
    .map((userDoc) => userDoc.get("email"))
    .filter((userEmail) => typeof userEmail === "string")
    .map((userEmail) => userEmail.toLowerCase());
}

async function sendPushToEmails(emails, notification) {
  const recipients = [...new Set(emails.filter(Boolean))];
  if (recipients.length === 0) return;

  const tokenSnapshots = await Promise.all(
    recipients.map((email) =>
      pushTokens.where("email", "==", email).get(),
    ),
  );
  const tokenDocs = tokenSnapshots.flatMap((snapshot) => snapshot.docs);
  if (tokenDocs.length === 0) return;

  if (process.env.FUNCTIONS_EMULATOR === "true") {
    logger.info("External FCM delivery skipped in emulator.", {
      recipientCount: recipients.length,
      deviceCount: tokenDocs.length,
      notificationType: notification.type,
    });
    return;
  }

  for (let offset = 0; offset < tokenDocs.length; offset += 500) {
    const batch = tokenDocs.slice(offset, offset + 500);
    const response = await messaging.sendEachForMulticast({
      tokens: batch.map((tokenDoc) => tokenDoc.get("token")),
      data: {
        title: notification.title,
        body: notification.body,
        url: notification.url,
        type: notification.type,
      },
      webpush: {
        headers: { TTL: "86400" },
      },
    });

    const invalidTokens = batch.filter((_, index) => {
      const errorCode = response.responses[index].error?.code;
      return (
        errorCode === "messaging/registration-token-not-registered" ||
        errorCode === "messaging/invalid-registration-token"
      );
    });
    await Promise.all(invalidTokens.map((tokenDoc) => tokenDoc.ref.delete()));

    const failedResponses = response.responses.filter((result) => result.error);
    if (failedResponses.length > 0) {
      logger.warn("Some push notifications could not be delivered.", {
        failedCount: failedResponses.length,
        totalCount: batch.length,
        errorCodes: [
          ...new Set(
            failedResponses.map((result) => result.error?.code ?? "unknown"),
          ),
        ],
      });
    }
  }
}

exports.notifyProjectApprovers = onDocumentWritten(
  "projects/{projectId}",
  async (event) => {
    const before = event.data?.before.exists
      ? event.data.before.data()
      : null;
    const after = event.data?.after.exists ? event.data.after.data() : null;
    const notification = getProjectApprovalNotification(before, after);
    if (!notification) return;

    const emails = await getUserEmailsByRoles(notification.roles);
    await sendPushToEmails(emails, {
      ...notification,
      type: "project_approval",
    });
  },
);

exports.notifyInventoryUsers = onDocumentWritten(
  "inventory_schedules/{scheduleId}",
  async (event) => {
    const before = event.data?.before.exists
      ? event.data.before.data()
      : null;
    const after = event.data?.after.exists ? event.data.after.data() : null;
    if (!after) return;

    const newAssigneeIds = getNewInventoryAssigneeIds(before, after);
    if (newAssigneeIds.length > 0) {
      const assigneeEmails = await getUserEmailsByIds(newAssigneeIds);
      await sendPushToEmails(assigneeEmails, {
        title: "Novo inventário atribuído",
        body: "Você recebeu um inventário para realizar.",
        url: "/inventory",
        type: "inventory_assigned",
      });
    }

    const approvalNotification = getInventoryApprovalNotification(before, after);
    if (!approvalNotification) return;

    const [requesterEmails, approverEmails] = await Promise.all([
      getUserEmailsByIds(after.requesterId ? [after.requesterId] : []),
      getUserEmailsByRoles(["admin", "diretoria"]),
    ]);
    await sendPushToEmails(
      [...requesterEmails, ...approverEmails],
      { ...approvalNotification, type: "inventory_approval" },
    );
  },
);

exports.notifyMovementApprovers = onDocumentWritten(
  "asset_movements/{movementId}",
  async (event) => {
    const before = event.data?.before.exists
      ? event.data.before.data()
      : null;
    const after = event.data?.after.exists ? event.data.after.data() : null;
    const notification = getMovementApprovalNotification(before, after);
    if (!notification) return;

    const costCenters = await db
      .collection("cost_centers")
      .where("code", "==", after.destinationCostCenter)
      .limit(1)
      .get();
    const costCenter = costCenters.docs[0]?.data();
    const [responsibleEmails, approverEmails] = await Promise.all([
      getUserEmailsByResponsible({
        email: costCenter?.responsibleEmail,
        name: costCenter?.responsible,
      }),
      getUserEmailsByRoles(["admin", "diretoria"]),
    ]);

    await sendPushToEmails([...responsibleEmails, ...approverEmails], {
      ...notification,
      type: "movement_approval",
    });
  },
);
