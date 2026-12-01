const assert = require("node:assert/strict");
const test = require("node:test");
const {
  getInventoryApprovalNotification,
  getMovementApprovalNotification,
  getNewInventoryAssigneeIds,
  getProjectApprovalNotification,
} = require("../notification-routing");

test("project status transitions notify the appropriate approver roles", () => {
  const expectedRoles = {
    aguardando_classificacao: ["classificacao", "admin", "diretoria"],
    aguardando_engenharia: ["engenharia", "admin", "diretoria"],
    aguardando_diretoria: ["diretoria", "admin"],
  };

  for (const [status, roles] of Object.entries(expectedRoles)) {
    const notification = getProjectApprovalNotification(
      { status: "draft" },
      { status },
    );
    assert.deepEqual(notification.roles, roles);
  }
});

test("projects that stay in the same or reach a terminal status do not notify", () => {
  assert.equal(
    getProjectApprovalNotification(
      { status: "aguardando_engenharia" },
      { status: "aguardando_engenharia" },
    ),
    null,
  );
  assert.equal(
    getProjectApprovalNotification(
      { status: "aguardando_diretoria" },
      { status: "aprovado" },
    ),
    null,
  );
});

test("only newly assigned inventory users are notified", () => {
  assert.deepEqual(
    getNewInventoryAssigneeIds(
      { status: "pending", userIds: ["u1"] },
      { status: "pending", userIds: ["u1", "u2", "u2"] },
    ),
    ["u2"],
  );
  assert.deepEqual(
    getNewInventoryAssigneeIds(
      { status: "draft", userIds: ["u1"] },
      { status: "pending", userIds: ["u1"] },
    ),
    ["u1"],
  );
  assert.deepEqual(
    getNewInventoryAssigneeIds(
      { status: "draft" },
      { status: "pending" },
    ),
    [],
  );
});

test("inventory approvals notify only on transition to waiting approval", () => {
  assert.ok(
    getInventoryApprovalNotification(
      { status: "pending" },
      { status: "waiting_approval" },
    ),
  );
  assert.equal(
    getInventoryApprovalNotification(
      { status: "waiting_approval" },
      { status: "waiting_approval" },
    ),
    null,
  );
});

test("movement approval notifications are restricted to cost center transfers", () => {
  assert.ok(
    getMovementApprovalNotification(
      { status: "draft" },
      { status: "pending_approval", type: "transfer_cost_center" },
    ),
  );
  assert.equal(
    getMovementApprovalNotification(
      { status: "draft" },
      { status: "pending_approval", type: "other" },
    ),
    null,
  );
  assert.equal(
    getMovementApprovalNotification(
      { status: "pending_approval", type: "transfer_cost_center" },
      { status: "pending_approval", type: "transfer_cost_center" },
    ),
    null,
  );
});
