import {
  SimulationPlan,
  SimulationPlanActionType,
  SimulationPlanAction,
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

    const refundedPurchaseIndices = new Set<number>();
    const processedRefundSteps = new Map<number, SimulationStepResult>();

    let replayFromScratch = false;
    let steps: SimulationStepResult[] = [];
    let activePurchaseMap = new Map<number, CalculationResult>();
    let activeItems: Array<{
      calcResult: CalculationResult;
      action: SimulationPlanPurchaseAction;
    }> = [];
    let currentState: CalculationStateSnapshot = { ...initialState };

    do {
      replayFromScratch = false;
      steps = [];
      activePurchaseMap = new Map();
      activeItems = [];
      currentState = { ...initialState };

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
            currentState = { ...step.stateAfter };
            if (!refundedPurchaseIndices.has(i)) {
              activePurchaseMap.set(i, step.calculationResult);
              activeItems.push({ calcResult: step.calculationResult, action });
            }
          }
        } else if (action.type === SimulationPlanActionType.REFUND) {
          const targetIdx = action.targetStepIndex;
          const cached = processedRefundSteps.get(i);

          let step: SimulationStepResult;
          if (cached) {
            step = cached;
          } else {
            step = this.processRefundAction(
              i,
              action,
              person,
              stateBefore,
              stepNotes,
              activePurchaseMap,
              initialState,
              plan.actions,
            );
          }
          steps.push(step);

          if (step.isSuccess && step.calculationResult) {
            if (!cached) {
              processedRefundSteps.set(i, step);
              if (refundedPurchaseIndices.has(targetIdx)) {
                // 理论上不会走这里，防止双重处理
              } else {
                refundedPurchaseIndices.add(targetIdx);
                replayFromScratch = true;
                activePurchaseMap.delete(targetIdx);
                const targetAction = plan.actions[
                  targetIdx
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
              }
            }
            currentState = { ...step.stateAfter };
          }

          if (replayFromScratch) {
            break;
          }
        }
      }
    } while (replayFromScratch);

    const recalcActiveItems: Array<{
      calcResult: CalculationResult;
      action: SimulationPlanPurchaseAction;
    }> = [];
    let recalcFinalState: CalculationStateSnapshot = { ...initialState };

    for (let i = 0; i < plan.actions.length; i++) {
      const action = plan.actions[i];
      if (action.type !== SimulationPlanActionType.PURCHASE) continue;
      if (refundedPurchaseIndices.has(i)) continue;

      const recordId = `SIM-${i + 1}-RECALC`;
      try {
        const { result, stateAfter } = this.engine.calculateWithState(
          recordId,
          person.id,
          action.institutionId,
          action.diseaseId,
          action.items,
          action.purchaseDate,
          recalcFinalState,
        );

        if (result.isSuccess) {
          recalcActiveItems.push({ calcResult: result, action });
          recalcFinalState = stateAfter;
        }
      } catch {
        // 忽略重算异常，理论上不会发生
      }
    }

    const trajectory = this.buildTrajectory(steps);
    const annualSummary = this.buildAnnualSummary(recalcActiveItems);
    const diseaseSummary = this.buildDiseaseSummary(recalcActiveItems);
    const medicineSummary = this.buildMedicineSummary(recalcActiveItems);
    const institutionSummary = this.buildInstitutionSummary(recalcActiveItems);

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
      finalState: recalcFinalState,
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
            `扣减起付线 ￥${result.deductibleAmount.toFixed(2)}，起付线已累计 ￥${result.annualDeductiblePaid.toFixed(2)}/${person.deductible.toFixed(2)}，剩余 ￥${result.deductibleRemaining.toFixed(2)}`,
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
    initialState: CalculationStateSnapshot,
    allActions: SimulationPlanAction[],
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

      let rollingRecalc: CalculationStateSnapshot = { ...initialState };
      for (let j = 0; j < stepIndex; j++) {
        if (j === action.targetStepIndex) continue;
        const prevAction = allActions[j];
        if (prevAction.type !== SimulationPlanActionType.PURCHASE) continue;
        const pa = prevAction as SimulationPlanPurchaseAction;
        const { stateAfter: newState } = this.engine.calculateWithState(
          `SIM-RECALC-${j}`,
          person.id,
          pa.institutionId,
          pa.diseaseId,
          pa.items,
          pa.purchaseDate,
          rollingRecalc,
        );
        rollingRecalc = newState;
      }
      stateAfter = {
        annualDeductiblePaid:
          Math.round(rollingRecalc.annualDeductiblePaid * 100) / 100,
        annualReimbursedAmount:
          Math.round(rollingRecalc.annualReimbursedAmount * 100) / 100,
        annualLimitRemaining:
          Math.round(rollingRecalc.annualLimitRemaining * 100) / 100,
      };

      const newDeductiblePaid = stateAfter.annualDeductiblePaid;
      const newReimbursedAmount = stateAfter.annualReimbursedAmount;

      const refundDetails = targetResult.details.map((d) => ({
        ...d,
        totalAmount: Math.round(-d.totalAmount * 100) / 100,
        reimbursableAmount: Math.round(-d.reimbursableAmount * 100) / 100,
        selfPayAmount: Math.round(-d.selfPayAmount * 100) / 100,
        nonReimbursableAmount: Math.round(-d.nonReimbursableAmount * 100) / 100,
      }));

      const refundDeductibleRemaining = Math.max(
        0,
        Math.round((person.deductible - newDeductiblePaid) * 100) / 100,
      );

      calcResult = {
        ...targetResult,
        recordId: refundRecordId,
        purchaseDate: action.refundDate,
        totalAmount: Math.round(-targetResult.totalAmount * 100) / 100,
        deductibleAmount:
          Math.round(-targetResult.deductibleAmount * 100) / 100,
        annualDeductiblePaid: newDeductiblePaid,
        deductibleRemaining: refundDeductibleRemaining,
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
    let selfPayAmount = 0;
    let recordCount = 0;

    for (const { calcResult } of activeItems) {
      totalAmount += calcResult.totalAmount;
      reimbursableAmount += calcResult.reimbursableAmount;
      selfPayAmount += calcResult.selfPayAmount;
      recordCount++;
    }

    return {
      totalAmount: Math.round(totalAmount * 100) / 100,
      reimbursableAmount: Math.round(reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(selfPayAmount * 100) / 100,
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
        existing.selfPayAmount += calcResult.selfPayAmount;
        existing.recordCount++;
      } else {
        diseaseMap.set(action.diseaseId, {
          diseaseId: action.diseaseId,
          diseaseName: calcResult.diseaseName,
          totalAmount: calcResult.totalAmount,
          reimbursableAmount: calcResult.reimbursableAmount,
          selfPayAmount: calcResult.selfPayAmount,
          recordCount: 1,
        });
      }
    }

    return Array.from(diseaseMap.values()).map((d) => ({
      ...d,
      totalAmount: Math.round(d.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(d.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(d.selfPayAmount * 100) / 100,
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
          existing.selfPayAmount += detail?.selfPayAmount || 0;
        } else {
          medicineMap.set(item.medicineId, {
            medicineId: item.medicineId,
            medicineName: item.medicineName,
            totalQuantity: item.quantity,
            totalAmount: item.totalAmount,
            reimbursableAmount: detail?.reimbursableAmount || 0,
            selfPayAmount: detail?.selfPayAmount || 0,
          });
        }
      }
    }

    return Array.from(medicineMap.values()).map((m) => ({
      ...m,
      totalAmount: Math.round(m.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(m.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(m.selfPayAmount * 100) / 100,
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
        existing.selfPayAmount += calcResult.selfPayAmount;
        existing.recordCount++;
      } else {
        institutionMap.set(action.institutionId, {
          institutionId: action.institutionId,
          institutionName: calcResult.institutionName,
          institutionType: action.channelType,
          totalAmount: calcResult.totalAmount,
          reimbursableAmount: calcResult.reimbursableAmount,
          selfPayAmount: calcResult.selfPayAmount,
          recordCount: 1,
        });
      }
    }

    return Array.from(institutionMap.values()).map((i) => ({
      ...i,
      totalAmount: Math.round(i.totalAmount * 100) / 100,
      reimbursableAmount: Math.round(i.reimbursableAmount * 100) / 100,
      selfPayAmount: Math.round(i.selfPayAmount * 100) / 100,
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
