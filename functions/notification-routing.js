const projectApprovalSteps = {
  aguardando_classificacao: {
    roles: ["classificacao", "admin", "diretoria"],
    body: "Há um projeto aguardando classificação.",
  },
  aguardando_engenharia: {
    roles: ["engenharia", "admin", "diretoria"],
    body: "Há um projeto aguardando análise de engenharia.",
  },
  aguardando_diretoria: {
    roles: ["diretoria", "admin"],
    body: "Há um projeto aguardando aprovação da diretoria.",
  },
};

function getProjectApprovalNotification(before, after) {
  if (!after || after.status === before?.status) return null;

  const step = projectApprovalSteps[after.status];
  if (!step) return null;

  return {
    roles: step.roles,
    title: "Aprovação de projeto",
    body: step.body,
    url: "/notifications",
  };
}

function getNewInventoryAssigneeIds(before, after) {
  if (!after || after.status !== "pending") return [];

  const previousUserIds =
    before?.status === "pending" && Array.isArray(before.userIds)
      ? before.userIds
      : [];
  const assignedUserIds = Array.isArray(after.userIds) ? after.userIds : [];
  const previousIds = new Set(previousUserIds.map(String));
  return [
    ...new Set(assignedUserIds.map(String).filter(Boolean)),
  ].filter((userId) => !previousIds.has(userId));
}

function getInventoryApprovalNotification(before, after) {
  if (
    !after ||
    after.status !== "waiting_approval" ||
    before?.status === "waiting_approval"
  ) {
    return null;
  }

  return {
    title: "Aprovação de inventário",
    body: "Há uma solicitação de inventário aguardando aprovação.",
    url: "/inventory",
  };
}

function getMovementApprovalNotification(before, after) {
  if (
    !after ||
    after.status !== "pending_approval" ||
    after.type !== "transfer_cost_center" ||
    (before?.status === "pending_approval" &&
      before?.type === "transfer_cost_center")
  ) {
    return null;
  }

  return {
    title: "Aprovação de movimentação",
    body: "Há uma movimentação de ativo aguardando aprovação.",
    url: "/asset-movements",
  };
}

module.exports = {
  getInventoryApprovalNotification,
  getMovementApprovalNotification,
  getNewInventoryAssigneeIds,
  getProjectApprovalNotification,
};
