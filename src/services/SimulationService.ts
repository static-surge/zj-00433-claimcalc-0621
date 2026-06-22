import {
  SimulationPlan,
  SimulationPlanActionType,
  SimulationPlanPurchaseAction,
  SimulationPlanRefundAction,
  SimulationStepResult,
  SimulationResult,
  CalculationStateSnapshot,
  CalculationResult,
  AnnualSummary,
  DiseaseSummary,
  MedicineSummary,
  InstitutionSummary,
  RecordStatus,
  PurchaseItem,
  ChannelType,
  InsuredPerson,
} from "../types";
import { repository } from "../repository/DataRepository";
import { claimEngine } from "../engine/ClaimCalculationEngine";

export class SimulationService {
  private repository = repository;
  private engine = claimEngine;

  runSimulation(plan: SimulationPlan): SimulationResult {
    const person = this.repository.getInsuredPerson(plan.insuredPersonId);
    if (!person) {
      throw new Error(`参保人 ${plan.insuredPersonId} 不存在`);
    }

    const initialState: CalculationStateSnapshot = {
      annualDeductiblePaid: person.annualDeductiblePaid,
      annualReimbursedAmount: person.annualReimbursedAmount,
      annualLimitRemaining: person.annualLimit - person.annualReimbursedAmount,
    };

    let currentState: CalculationStateSnapshot = { ...initialState };
    const steps: SimulationStepResult[] = [];
    const activePurchaseMap = new Map<number, CalculationResult>();
    const activeItems: Array<{
      calcResult: CalculationResult;
      action: SimulationPlanPurchaseAction;
    }> = [];

    for (let i = 0; i < plan.actions.length; i++) {
      const action = plan.actions[i];
      const stateBefore: CalculationStateSnapshot = { ...currentState };
      const stepNotes: string[] = [];

      if (action.type === SimulationPlanActionType.PURCHASE) {
        const step = this.processPurchaseAction(
          i,
          action,
          person,
          stateBefore,
          stepNotes,
        );
        steps.push(step);

        if (step.isSuccess && step.calculationResult) {
          activePurchaseMap.set(i, step.calculationResult);
          activeItems.push({ calcResult: step.calculationResult, action });
          currentState = { ...step.stateAfter };
        }
      } else if (action.type === SimulationPlanActionType.REFUND) {
        const step = this.processRefundAction(
          i,
          action,
          person,
          stateBefore,
          stepNotes,
          activePurchaseMap,
        );
        steps.push(step);

        if (step.isSuccess && step.calculationResult) {
          const targetAction = plan.actions[
            action.targetStepIndex
          ] as SimulationPlanPurchaseAction;
          if (targetAction) {
            const idx = activeItems.findIndex(
              (ai) =>
                ai.calcResult.recordId ===
                step.calculationResult?.recordId?.replace(/-REFUND$/, ""),
            );
            if (idx >= 0) {
              activeItems.splice(idx, 1);
            }
          }
          activePurchaseMap.delete(action.targetStepIndex);
          currentState = { ...step.stateAfter };
        }
      }
    }

    const trajectory = this.buildTrajectory(steps);
    const annualSummary = this.buildAnnualSummary(activeItems);
    const diseaseSummary = this.buildDiseaseSummary(activeItems);
    const medicineSummary = this.buildMedicineSummary(activeItems);
    const institutionSummary = this.buildInstitutionSummary(activeItems);

    let successSteps = 0;
    let failedSteps = 0;
    for (const s of steps) {
      if (s.isSuccess) successSteps++;
      else failedSteps++;
    }

    return {
      planId: plan.id,
      planName: plan.name,
      insuredPersonId: person.id,
      insuredPersonName: person.name,
      annualLimit: person.annualLimit,
      deductible: person.deductible,
      reimbursementRatio: person.reimbursementRatio,
      steps,
      initialState,
      finalState: currentState,
      trajectory,
      annualSummary,
      diseaseSummary,
      medicineSummary,
      institutionSummary,
      totalSteps: steps.length,
      successSteps,
      failedSteps,
    };
  }

  private processPurchaseAction(
    stepIndex: number,
    action: SimulationPlanPurchaseAction,
    person: InsuredPerson,
    stateBefore: CalculationStateSnapshot,
    stepNotes: string[],
  ): SimulationStepResult {
    const recordId = `SIM-${stepIndex + 1}-${Date.now().toString(36).toUpperCase()}`;

    const institution = this.repository.getInstitution(action.institutionId);
    const disease = this.repository.getDisease(action.diseaseId);

    const actionDescription = `购药 - ${institution?.name || "未知机构"} / ${disease?.name || "未知病种"} (${action.purchaseDate})`;

    let calcResult: CalculationResult | null = null;
    let stateAfter: CalculationStateSnapshot = { ...stateBefore };
    let isSuccess = true;
    let errorMessage: string | undefined;

    try {
      const { result, stateAfter: newState } = this.engine.calculateWithState(
        recordId,
        person.id,
        action.institutionId,
        action.diseaseId,
        action.items,
        action.purchaseDate,
        stateBefore,
      );
      calcResult = result;
      stateAfter = newState;

      if (!result.isSuccess) {
        isSuccess = false;
        errorMessage = result.nonReimbursableReasons.join("; ");
        stepNotes.push(`核算失败: ${errorMessage}`);
      } else {
        if (result.deductibleAmount > 0) {
          stepNotes.push(
            `扣减起付线 ￥${result.deductibleAmount.toFixed(2)}，起付线已累计 ￥${result.deductibleRemaining.toFixed(2)}/${person.deductible.toFixed(2)}`,
          );
        }
        if (
          result.nonReimbursableReasons.length > 0 &&
          result.nonReimbursableReasons.includes("超出年度限额")
        ) {
          stepNotes.push(
            `触发年度限额 ￥${person.annualLimit.toFixed(2)}，超出部分不予报销`,
          );
        }
        const singlePaymentDetail = result.details.filter(
          (d) => d.isSinglePayment && d.reimbursableAmount > 0,
        );
        if (singlePaymentDetail.length > 0) {
          const names = singlePaymentDetail
            .map((d) => d.medicineName)
            .join("、");
          stepNotes.push(`含单独支付药品: ${names}，按单独比例报销`);
        }
      }
    } catch (err: any) {
      isSuccess = false;
      errorMessage = err?.message || "未知错误";
      stepNotes.push(`异常: ${errorMessage}`);
    }

    const deltaDeductible =
      Math.round(
        (stateAfter.annualDeductiblePaid - stateBefore.annualDeductiblePaid) *
          100,
      ) / 100;
    const deltaReimbursed =
      Math.round(
        (stateAfter.annualReimbursedAmount -
          stateBefore.annualReimbursedAmount) *
          100,
      ) / 100;

    return {
      stepIndex,
      action,
      actionDescription,
      stateBefore,
      calculationResult: calcResult,
      stateAfter,
      deltaDeductible,
      deltaReimbursed,
      notes: stepNotes,
      isSuccess,
      errorMessage,
    };
  }

  private processRefundAction(
    stepIndex: number,
    action: SimulationPlanRefundAction,
    person: InsuredPerson,
    stateBefore: CalculationStateSnapshot,
    stepNotes: string[],
    activePurchaseMap: Map<number, CalculationResult>,
  ): SimulationStepResult {
    const targetResult = activePurchaseMap.get(action.targetStepIndex);
    const actionDescription = `退费 - 冲正第 ${action.targetStepIndex + 1} 步购药 (${action.refundDate})`;

    let calcResult: CalculationResult | null = null;
    let stateAfter: CalculationStateSnapshot = { ...stateBefore };
    let isSuccess = true;
    let errorMessage: string | undefined;

    if (!targetResult) {
      isSuccess = false;
      errorMessage = `未找到第 ${action.targetStepIndex + 1} 步的有效购药记录，或已被冲正`;
      stepNotes.push(errorMessage);
    } else if (!targetResult.isSuccess) {
      isSuccess = false;
      errorMessage = "目标购药记录核算失败，无法退费";
      stepNotes.push(errorMessage);
    } else {
      const refundRecordId = `${targetResult.recordId}-REFUND`;

      const newDeductiblePaid = Math.max(
        0,
        Math.round(
          (stateBefore.annualDeductiblePaid - targetResult.deductibleAmount) *
            100,
        ) / 100,
      );
      const newReimbursedAmount = Math.max(
        0,
        Math.round(
          (stateBefore.annualReimbursedAmount -
            targetResult.reimbursableAmount) *
            100,
        ) / 100,
      );
      stateAfter = {
        annualDeductiblePaid: newDeductiblePaid,
        annualReimbursedAmount: newReimbursedAmount,
        annualLimitRemaining:
          Math.round((person.annualLimit - newReimbursedAmount) * 100) / 100,
      };

      const refundDetails = targetResult.details.map((d) => ({
        ...d,
        totalAmount: Math.round(-d.totalAmount * 100) / 100,
        reimbursableAmount: Math.round(-d.reimbursableAmount * 100) / 100,
        selfPayAmount: Math.round(-d.selfPayAmount * 100) / 100,
        nonReimbursableAmount: Math.round(-d.nonReimbursableAmount * 100) / 100,
      }));

      calcResult = {
        ...targetResult,
        recordId: refundRecordId,
        purchaseDate: action.refundDate,
        totalAmount: Math.round(-targetResult.totalAmount * 100) / 100,
        deductibleAmount:
          Math.round(-targetResult.deductibleAmount * 100) / 100,
        deductibleRemaining: newDeductiblePaid,
        reimbursableAmount:
          Math.round(-targetResult.reimbursableAmount * 100) / 100,
        selfPayAmount: Math.round(-targetResult.selfPayAmount * 100) / 100,
        nonReimbursableAmount:
          Math.round(-targetResult.nonReimbursableAmount * 100) / 100,
        annualReimbursedAfter: newReimbursedAmount,
        annualLimitRemaining: stateAfter.annualLimitRemaining,
        details: refundDetails,
        nonReimbursableReasons: ["退费冲正"],
      };

      stepNotes.push(
        `冲正起付线 ￥${targetResult.deductibleAmount.toFixed(2)}，冲正报销金额 ￥${targetResult.reimbursableAmount.toFixed(2)}`,
      );
      if (stateAfter.annualLimitRemaining > 0) {
        stepNotes.push(
          `年度限额恢复可用 ￥${stateAfter.annualLimitRemaining.toFixed(2)}`,
        );
      }
    }

    const deltaDeductible =
      Math.round(
        (stateAfter.annualDeductiblePaid - stateBefore.annualDeductiblePaid) *
          100,
      ) / 100;
    const deltaReimbursed =
      Math.round(
        (stateAfter.annualReimbursedAmount -
          stateBefore.annualReimbursedAmount) *
          100,
      ) / 100;

    return {
      stepIndex,
      action,
      actionDescription,
      stateBefore,
      calculationResult: calcResult,
      stateAfter,
      deltaDeductible,
      deltaReimbursed,
      notes: stepNotes,
      isSuccess,
      errorMessage,
    };
  }

  private buildTrajectory(steps: SimulationStepResult[]): CalculationResult[] {
    const results: CalculationResult[] = [];
    for (const step of steps) {
      if (step.calculationResult) {
        const r = { ...step.calculationResult };
        if (step.action.type === SimulationPlanActionType.REFUND) {
          r.nonReimbursableReasons = [...r.nonReimbursableReasons, "模拟退费"];
        }
        results.push(r);
      }
    }
    return results;
  }

  private buildAnnualSummary(
    activeItems: Array<{
      calcResult: CalculationResult;
      action: SimulationPlanPurchaseAction;
    }>,
  ): AnnualSummary {
    let totalAmount = 0;
    let reimbursableAmount = 0;
    let recordCount = 0;

    for (const { calcResult } of activeItems) {
      totalAmount += calcResult.totalAmount;
      reimbursableAmount += calcResult.reimbursableAmount;
      recordCount++;
    }

    return {
      totalAmount: Math.round(totalAmount * 100) / 100,
      reimbursableAmount: Math.round(reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round((totalAmount - reimbursableAmount) * 100) / 100,
      recordCount,
    };
  }

  private buildDiseaseSummary(
    activeItems: Array<{
      calcResult: CalculationResult;
      action: SimulationPlanPurchaseAction;
    }>,
  ): DiseaseSummary[] {
    const diseaseMap = new Map<string, DiseaseSummary>();

    for (const { calcResult, action } of activeItems) {
      const existing = diseaseMap.get(action.diseaseId);
      if (existing) {
        existing.totalAmount += calcResult.totalAmount;
        existing.reimbursableAmount += calcResult.reimbursableAmount;
        existing.recordCount++;
      } else {
        diseaseMap.set(action.diseaseId, {
          diseaseId: action.diseaseId,
          diseaseName: calcResult.diseaseName,
          totalAmount: calcResult.totalAmount,
          reimbursableAmount: calcResult.reimbursableAmount,
          recordCount: 1,
        });
      }
    }

    return Array.from(diseaseMap.values()).map((d) => ({
      ...d,
      totalAmount: Math.round(d.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(d.reimbursableAmount * 100) / 100,
    }));
  }

  private buildMedicineSummary(
    activeItems: Array<{
      calcResult: CalculationResult;
      action: SimulationPlanPurchaseAction;
    }>,
  ): MedicineSummary[] {
    const medicineMap = new Map<string, MedicineSummary>();

    for (const { calcResult, action } of activeItems) {
      for (let i = 0; i < action.items.length; i++) {
        const item = action.items[i];
        const detail = calcResult.details[i];
        const existing = medicineMap.get(item.medicineId);

        if (existing) {
          existing.totalQuantity += item.quantity;
          existing.totalAmount += item.totalAmount;
          existing.reimbursableAmount += detail?.reimbursableAmount || 0;
        } else {
          medicineMap.set(item.medicineId, {
            medicineId: item.medicineId,
            medicineName: item.medicineName,
            totalQuantity: item.quantity,
            totalAmount: item.totalAmount,
            reimbursableAmount: detail?.reimbursableAmount || 0,
          });
        }
      }
    }

    return Array.from(medicineMap.values()).map((m) => ({
      ...m,
      totalAmount: Math.round(m.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(m.reimbursableAmount * 100) / 100,
    }));
  }

  private buildInstitutionSummary(
    activeItems: Array<{
      calcResult: CalculationResult;
      action: SimulationPlanPurchaseAction;
    }>,
  ): InstitutionSummary[] {
    const institutionMap = new Map<string, InstitutionSummary>();

    for (const { calcResult, action } of activeItems) {
      const existing = institutionMap.get(action.institutionId);
      if (existing) {
        existing.totalAmount += calcResult.totalAmount;
        existing.reimbursableAmount += calcResult.reimbursableAmount;
        existing.recordCount++;
      } else {
        institutionMap.set(action.institutionId, {
          institutionId: action.institutionId,
          institutionName: calcResult.institutionName,
          institutionType: action.channelType,
          totalAmount: calcResult.totalAmount,
          reimbursableAmount: calcResult.reimbursableAmount,
          recordCount: 1,
        });
      }
    }

    return Array.from(institutionMap.values()).map((i) => ({
      ...i,
      totalAmount: Math.round(i.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(i.reimbursableAmount * 100) / 100,
    }));
  }

  buildPlan(
    insuredPersonId: string,
    name: string,
    actions: SimulationPlan["actions"],
  ): SimulationPlan {
    return {
      id:
        "SIM-PLAN-" +
        Date.now().toString(36).toUpperCase() +
        Math.random().toString(36).substr(2, 4).toUpperCase(),
      insuredPersonId,
      name,
      actions,
      createdAt: new Date().toISOString(),
    };
  }

  createPurchaseAction(
    institutionId: string,
    diseaseId: string,
    items: PurchaseItem[],
    purchaseDate: string,
    channelType: ChannelType,
  ): SimulationPlanPurchaseAction {
    return {
      type: SimulationPlanActionType.PURCHASE,
      institutionId,
      diseaseId,
      items,
      purchaseDate,
      channelType,
    };
  }

  createRefundAction(
    targetStepIndex: number,
    refundDate: string,
  ): SimulationPlanRefundAction {
    return {
      type: SimulationPlanActionType.REFUND,
      targetStepIndex,
      refundDate,
    };
  }
}

export const simulationService = new SimulationService();
