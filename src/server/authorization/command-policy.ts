type CommandDecision =
  { allowed: true } | { allowed: false; reasonCode: string };

const allowedCommands: Record<string, Record<string, readonly string[]>> = {
  sales: {
    lead: ["record-follow-up"],
  },
  dispatch: {
    service_request: ["triage-request"],
    work_order: ["dispatch-engineer"],
  },
  engineer: {
    work_order: ["record-physical-isolation", "record-diagnosis"],
  },
  warehouse: {
    parts_request: ["reserve-parts"],
  },
  supervisor: {
    warranty_review: ["decide-warranty"],
  },
  customer_admin: {
    installation_contract: ["confirm-contract"],
    service_request: ["cancel-service-request", "supplement-service-request"],
    work_order: ["accept-service-result"],
  },
  customer_operator: {
    service_request: ["cancel-service-request", "supplement-service-request"],
    work_order: ["accept-service-result"],
  },
  reviewer: {
    warranty_review: ["review-warranty"],
  },
};

const supervisorInvariantReasons: Record<string, string> = {
  "confirm-contract": "customer_confirmation_separation",
  "confirm-installation": "customer_confirmation_separation",
  "waive-safety-qualification": "safety_qualification_cannot_be_waived",
  "set-inventory": "inventory_requires_compensating_transaction",
  "overwrite-evidence": "submitted_evidence_is_immutable",
  "rewrite-sla": "sla_fact_is_immutable",
};

export function decideDemoCommand(input: {
  identityKey: string;
  objectType: string;
  commandKey: string;
}): CommandDecision {
  const permitted = allowedCommands[input.identityKey]?.[input.objectType];
  if (permitted?.includes(input.commandKey)) return { allowed: true };

  if (input.identityKey === "supervisor") {
    return {
      allowed: false,
      reasonCode:
        supervisorInvariantReasons[input.commandKey] ?? "role_not_permitted",
    };
  }
  if (
    input.identityKey === "customer_operator" &&
    [
      "confirm-contract",
      "confirm-installation",
      "confirm-paid-repair",
    ].includes(input.commandKey)
  ) {
    return { allowed: false, reasonCode: "customer_admin_required" };
  }
  if (
    input.identityKey === "reviewer" &&
    input.commandKey === "decide-warranty"
  ) {
    return { allowed: false, reasonCode: "independent_review_only" };
  }
  return { allowed: false, reasonCode: "role_not_permitted" };
}
