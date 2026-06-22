import {
  Disease,
  MedicineCatalog,
  MedicalInstitution,
  InsuredPerson,
  InsuranceType,
  ChannelType,
  PurchaseItem,
  CalculationResult,
} from "../src/types";
import { repository } from "../src/repository/DataRepository";
import { claimService } from "../src/services/ClaimService";
import { queryService } from "../src/services/QueryService";
import { simulationService } from "../src/services/SimulationService";
import { claimEngine } from "../src/engine/ClaimCalculationEngine";

function setupBoundaryTestData(): void {
  const diseases: Disease[] = [
    { id: "D001", name: "高血压", code: "I10", category: "心血管系统" },
  ];
  diseases.forEach((d) => repository.addDisease(d));

  const institutions: MedicalInstitution[] = [
    {
      id: "H001",
      name: "市第一人民医院",
      code: "HOSP001",
      type: ChannelType.HOSPITAL,
      level: "三级甲等",
      isDesignated: true,
    },
  ];
  institutions.forEach((i) => repository.addInstitution(i));

  const medicines: MedicineCatalog[] = [
    {
      id: "M001",
      name: "硝苯地平缓释片",
      code: "YP001",
      specification: "20mg*30片",
      unit: "盒",
      price: 100,
      isSinglePayment: false,
      effectiveDate: "2024-01-01",
      expiryDate: "2026-12-31",
      applicableDiseases: ["D001"],
      allowedInstitutions: ["H001"],
      reimbursementRatio: 0,
    },
    {
      id: "M002",
      name: "沙库巴曲缬沙坦钠片",
      code: "YP002",
      specification: "100mg*14片",
      unit: "盒",
      price: 200,
      isSinglePayment: true,
      effectiveDate: "2024-01-01",
      expiryDate: "2026-12-31",
      applicableDiseases: ["D001"],
      allowedInstitutions: ["H001"],
      reimbursementRatio: 0.6,
    },
  ];
  medicines.forEach((m) => repository.addMedicine(m));
}

function createTestPerson(id: string): InsuredPerson {
  return {
    id,
    name: "测试人" + id,
    idCard: "test-" + id,
    insuranceType: InsuranceType.RESIDENT,
    annualReimbursedAmount: 0,
    annualDeductiblePaid: 0,
    annualLimit: 2000,
    deductible: 300,
    reimbursementRatio: 0.5,
    diseaseRecords: [
      {
        diseaseId: "D001",
        diseaseName: "高血压",
        registeredAt: "2024-01-01",
        isActive: true,
      },
    ],
  };
}

describe("边界场景：首笔低于起付线的三笔交易", () => {
  beforeEach(() => {
    setupBoundaryTestData();
  });

  afterEach(() => {
    (repository as any).insuredPersons.clear();
    (repository as any).medicineCatalogs.clear();
    (repository as any).institutions.clear();
    (repository as any).purchaseRecords.clear();
    (repository as any).diseases.clear();
    (claimService as any).personInitialStates.clear();
  });

  test("三笔普通药品交易 - 首笔未扣满、第二笔补足、第三笔正常报销", () => {
    const person = createTestPerson("B001");
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 1,
        unitPrice: 100,
        totalAmount: 100,
      },
    ];

    const result1 = claimService.registerPurchase(
      "B001",
      "H001",
      "D001",
      items1,
      "2025-01-10",
      ChannelType.HOSPITAL,
    );

    console.log("\n=== 第一笔（100元，低于起付线300元） ===");
    console.log("总金额:", result1.totalAmount);
    console.log("扣起付线:", result1.deductibleAmount);
    console.log("起付线已支付(annualDeductiblePaid):", result1.annualDeductiblePaid);
    console.log("起付线剩余(deductibleRemaining):", result1.deductibleRemaining);
    console.log("Person起付线已支付:", repository.getInsuredPerson("B001")?.annualDeductiblePaid);
    console.log("报销金额:", result1.reimbursableAmount);
    console.log("自付金额:", result1.selfPayAmount);
    console.log("年度限额剩余:", result1.annualLimitRemaining);
    console.log("年度已报销:", result1.annualReimbursedAfter);

    expect(result1.isSuccess).toBe(true);
    expect(result1.totalAmount).toBe(100);
    expect(result1.deductibleAmount).toBe(100);
    expect(result1.annualDeductiblePaid).toBe(100);
    expect(result1.deductibleRemaining).toBe(200);
    expect(result1.reimbursableAmount).toBe(0);
    expect(result1.selfPayAmount).toBe(100);

    const personAfter1 = repository.getInsuredPerson("B001")!;
    expect(personAfter1.annualDeductiblePaid).toBe(100);
    expect(personAfter1.annualReimbursedAmount).toBe(0);
    expect(personAfter1.annualLimit - personAfter1.annualReimbursedAmount).toBe(result1.annualLimitRemaining);
    expect(personAfter1.deductible - personAfter1.annualDeductiblePaid).toBe(result1.deductibleRemaining);

    const items2: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 3,
        unitPrice: 100,
        totalAmount: 300,
      },
    ];

    const result2 = claimService.registerPurchase(
      "B001",
      "H001",
      "D001",
      items2,
      "2025-02-10",
      ChannelType.HOSPITAL,
    );

    console.log("\n=== 第二笔（300元，补足起付线） ===");
    console.log("总金额:", result2.totalAmount);
    console.log("扣起付线:", result2.deductibleAmount);
    console.log("起付线已支付(annualDeductiblePaid):", result2.annualDeductiblePaid);
    console.log("起付线剩余(deductibleRemaining):", result2.deductibleRemaining);
    console.log("Person起付线已支付:", repository.getInsuredPerson("B001")?.annualDeductiblePaid);
    console.log("报销金额:", result2.reimbursableAmount);
    console.log("自付金额:", result2.selfPayAmount);
    console.log("年度限额剩余:", result2.annualLimitRemaining);
    console.log("年度已报销:", result2.annualReimbursedAfter);

    expect(result2.isSuccess).toBe(true);
    expect(result2.totalAmount).toBe(300);
    expect(result2.deductibleAmount).toBe(200);
    expect(result2.annualDeductiblePaid).toBe(300);
    expect(result2.deductibleRemaining).toBe(0);
    expect(result2.reimbursableAmount).toBe(50);
    expect(result2.selfPayAmount).toBe(250);

    const personAfter2 = repository.getInsuredPerson("B001")!;
    expect(personAfter2.annualDeductiblePaid).toBe(300);
    expect(personAfter2.annualReimbursedAmount).toBe(50);
    expect(personAfter2.annualLimit - personAfter2.annualReimbursedAmount).toBe(result2.annualLimitRemaining);
    expect(personAfter2.deductible - personAfter2.annualDeductiblePaid).toBe(result2.deductibleRemaining);

    const items3: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 2,
        unitPrice: 100,
        totalAmount: 200,
      },
    ];

    const result3 = claimService.registerPurchase(
      "B001",
      "H001",
      "D001",
      items3,
      "2025-03-10",
      ChannelType.HOSPITAL,
    );

    console.log("\n=== 第三笔（200元，正常报销） ===");
    console.log("总金额:", result3.totalAmount);
    console.log("扣起付线:", result3.deductibleAmount);
    console.log("起付线已支付(annualDeductiblePaid):", result3.annualDeductiblePaid);
    console.log("起付线剩余(deductibleRemaining):", result3.deductibleRemaining);
    console.log("Person起付线已支付:", repository.getInsuredPerson("B001")?.annualDeductiblePaid);
    console.log("报销金额:", result3.reimbursableAmount);
    console.log("自付金额:", result3.selfPayAmount);
    console.log("年度限额剩余:", result3.annualLimitRemaining);
    console.log("年度已报销:", result3.annualReimbursedAfter);

    expect(result3.isSuccess).toBe(true);
    expect(result3.totalAmount).toBe(200);
    expect(result3.deductibleAmount).toBe(0);
    expect(result3.annualDeductiblePaid).toBe(300);
    expect(result3.deductibleRemaining).toBe(0);
    expect(result3.reimbursableAmount).toBe(100);
    expect(result3.selfPayAmount).toBe(100);

    const personAfter3 = repository.getInsuredPerson("B001")!;
    expect(personAfter3.annualDeductiblePaid).toBe(300);
    expect(personAfter3.annualReimbursedAmount).toBe(150);
    expect(personAfter3.annualLimit - personAfter3.annualReimbursedAmount).toBe(result3.annualLimitRemaining);
    expect(personAfter3.deductible - personAfter3.annualDeductiblePaid).toBe(result3.deductibleRemaining);

    const summary = queryService.getAnnualSummary("B001");
    console.log("\n=== 年度汇总 ===");
    console.log("总金额:", summary.totalAmount);
    console.log("报销:", summary.reimbursableAmount);
    console.log("自付:", summary.selfPayAmount);
    console.log("记录数:", summary.recordCount);

    expect(summary.totalAmount).toBe(600);
    expect(summary.reimbursableAmount).toBe(150);
    expect(summary.recordCount).toBe(3);

    const personFinal = repository.getInsuredPerson("B001")!;
    const annualLimitRemainingCalc = personFinal.annualLimit - personFinal.annualReimbursedAmount;
    const deductibleRemainingCalc = personFinal.deductible - personFinal.annualDeductiblePaid;
    console.log("\n=== 一致性校验 ===");
    console.log("Person状态 - 起付线已付:", personFinal.annualDeductiblePaid);
    console.log("Person状态 - 起付线剩余:", deductibleRemainingCalc);
    console.log("Person状态 - 已报销:", personFinal.annualReimbursedAmount);
    console.log("Person状态 - 限额剩余:", annualLimitRemainingCalc);
    console.log("最后一条记录 - 起付线已付:", result3.annualDeductiblePaid);
    console.log("最后一条记录 - 起付线剩余:", result3.deductibleRemaining);
    console.log("最后一条记录 - 限额剩余:", result3.annualLimitRemaining);

    expect(personFinal.annualDeductiblePaid).toBe(result3.annualDeductiblePaid);
    expect(deductibleRemainingCalc).toBe(result3.deductibleRemaining);
    expect(annualLimitRemainingCalc).toBe(result3.annualLimitRemaining);
  });

  test("混合普通药品和单独支付药品 - 边界场景", () => {
    const person = createTestPerson("B002");
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 1,
        unitPrice: 100,
        totalAmount: 100,
      },
      {
        medicineId: "M002",
        medicineName: "沙库巴曲缬沙坦钠片",
        quantity: 1,
        unitPrice: 200,
        totalAmount: 200,
      },
    ];

    const result1 = claimService.registerPurchase(
      "B002",
      "H001",
      "D001",
      items1,
      "2025-01-10",
      ChannelType.HOSPITAL,
    );

    console.log("\n=== 第一笔（100元普通 + 200元单独支付） ===");
    console.log("总金额:", result1.totalAmount);
    console.log("扣起付线:", result1.deductibleAmount);
    console.log("起付线已付:", result1.annualDeductiblePaid);
    console.log("起付线剩余:", result1.deductibleRemaining);
    console.log("报销金额:", result1.reimbursableAmount);
    console.log("自付金额:", result1.selfPayAmount);
    console.log("年度限额剩余:", result1.annualLimitRemaining);
    console.log("明细:");
    result1.details.forEach((d, i) => {
      console.log(`  药品${i + 1}: ${d.medicineName} - 单独支付:${d.isSinglePayment} - 报销:${d.reimbursableAmount} - 自付:${d.selfPayAmount}`);
    });

    expect(result1.isSuccess).toBe(true);
    expect(result1.totalAmount).toBe(300);
    expect(result1.deductibleAmount).toBe(100);
    expect(result1.annualDeductiblePaid).toBe(100);
    expect(result1.deductibleRemaining).toBe(200);
    expect(result1.details[0].isSinglePayment).toBe(false);
    expect(result1.details[1].isSinglePayment).toBe(true);
    expect(result1.details[1].reimbursementRatio).toBe(0.6);

    const normalReimb = result1.details[0].reimbursableAmount;
    const singleReimb = result1.details[1].reimbursableAmount;
    console.log("普通药品报销:", normalReimb);
    console.log("单独支付药品报销:", singleReimb);
    expect(normalReimb).toBe(0);
    expect(singleReimb).toBe(120);
    expect(result1.reimbursableAmount).toBe(120);

    const personAfter1 = repository.getInsuredPerson("B002")!;
    console.log("Person状态 - 起付线已付:", personAfter1.annualDeductiblePaid);
    console.log("Person状态 - 已报销:", personAfter1.annualReimbursedAmount);
    expect(personAfter1.annualDeductiblePaid).toBe(100);
    expect(personAfter1.annualReimbursedAmount).toBe(120);
    expect(personAfter1.deductible - personAfter1.annualDeductiblePaid).toBe(result1.deductibleRemaining);
  });

  test("退费冲正 - 首笔部分扣起付线后退费", () => {
    const person = createTestPerson("B003");
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 1,
        unitPrice: 100,
        totalAmount: 100,
      },
    ];

    const result1 = claimService.registerPurchase(
      "B003",
      "H001",
      "D001",
      items1,
      "2025-01-10",
      ChannelType.HOSPITAL,
    );

    const items2: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 3,
        unitPrice: 100,
        totalAmount: 300,
      },
    ];

    const result2 = claimService.registerPurchase(
      "B003",
      "H001",
      "D001",
      items2,
      "2025-02-10",
      ChannelType.HOSPITAL,
    );

    console.log("\n=== 退费前状态 ===");
    console.log("第一笔 - 扣起付线:", result1.deductibleAmount, "，报销:", result1.reimbursableAmount);
    console.log("第二笔 - 扣起付线:", result2.deductibleAmount, "，报销:", result2.reimbursableAmount);
    
    const personBefore = repository.getInsuredPerson("B003")!;
    console.log("Person - 起付线已付:", personBefore.annualDeductiblePaid);
    console.log("Person - 已报销:", personBefore.annualReimbursedAmount);

    const summaryBefore = queryService.getAnnualSummary("B003");
    console.log("汇总 - 报销:", summaryBefore.reimbursableAmount);

    const refundResult = claimService.refund(result1.recordId);
    expect(refundResult).not.toBeNull();

    console.log("\n=== 退费后状态 ===");
    console.log("退费结果 - 扣起付线:", refundResult?.deductibleAmount);
    console.log("退费结果 - 报销:", refundResult?.reimbursableAmount);
    console.log("退费结果 - 起付线已付:", refundResult?.annualDeductiblePaid);
    console.log("退费结果 - 起付线剩余:", refundResult?.deductibleRemaining);
    console.log("退费结果 - 年度限额剩余:", refundResult?.annualLimitRemaining);

    const personAfter = repository.getInsuredPerson("B003")!;
    console.log("Person - 起付线已付:", personAfter.annualDeductiblePaid);
    console.log("Person - 起付线剩余:", personAfter.deductible - personAfter.annualDeductiblePaid);
    console.log("Person - 已报销:", personAfter.annualReimbursedAmount);
    console.log("Person - 限额剩余:", personAfter.annualLimit - personAfter.annualReimbursedAmount);

    const summaryAfter = queryService.getAnnualSummary("B003");
    console.log("汇总 - 报销:", summaryAfter.reimbursableAmount);
    console.log("汇总 - 记录数:", summaryAfter.recordCount);

    const records = repository.getActiveRecordsByInsuredPerson("B003");
    expect(records.length).toBe(1);
    const remainingRecord = records[0];
    console.log("剩余记录 - 扣起付线:", remainingRecord.calculationResult?.deductibleAmount);
    console.log("剩余记录 - 报销:", remainingRecord.calculationResult?.reimbursableAmount);
    console.log("剩余记录 - 起付线已付:", remainingRecord.calculationResult?.annualDeductiblePaid);
    console.log("剩余记录 - 起付线剩余:", remainingRecord.calculationResult?.deductibleRemaining);
    console.log("剩余记录 - 限额剩余:", remainingRecord.calculationResult?.annualLimitRemaining);

    expect(personAfter.annualDeductiblePaid).toBe(300);
    expect(personAfter.annualReimbursedAmount).toBe(0);
    expect(remainingRecord.calculationResult?.deductibleAmount).toBe(300);
    expect(remainingRecord.calculationResult?.reimbursableAmount).toBe(0);
    expect(remainingRecord.calculationResult?.annualDeductiblePaid).toBe(300);
    expect(remainingRecord.calculationResult?.deductibleRemaining).toBe(0);

    expect(personAfter.annualDeductiblePaid).toBe(remainingRecord.calculationResult?.annualDeductiblePaid);
    expect(personAfter.deductible - personAfter.annualDeductiblePaid).toBe(remainingRecord.calculationResult?.deductibleRemaining);
    expect(personAfter.annualLimit - personAfter.annualReimbursedAmount).toBe(remainingRecord.calculationResult?.annualLimitRemaining);
  });
});

describe("边界场景：模拟服务中的三笔交易", () => {
  beforeEach(() => {
    setupBoundaryTestData();
  });

  afterEach(() => {
    (repository as any).insuredPersons.clear();
    (repository as any).medicineCatalogs.clear();
    (repository as any).institutions.clear();
    (repository as any).purchaseRecords.clear();
    (repository as any).diseases.clear();
  });

  test("模拟三笔普通药品交易", () => {
    const person = createTestPerson("S001");
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      { medicineId: "M001", medicineName: "硝苯地平缓释片", quantity: 1, unitPrice: 100, totalAmount: 100 },
    ];
    const items2: PurchaseItem[] = [
      { medicineId: "M001", medicineName: "硝苯地平缓释片", quantity: 3, unitPrice: 100, totalAmount: 300 },
    ];
    const items3: PurchaseItem[] = [
      { medicineId: "M001", medicineName: "硝苯地平缓释片", quantity: 2, unitPrice: 100, totalAmount: 200 },
    ];

    const plan = simulationService.buildPlan("S001", "三笔交易边界测试", [
      simulationService.createPurchaseAction("H001", "D001", items1, "2025-01-10", ChannelType.HOSPITAL),
      simulationService.createPurchaseAction("H001", "D001", items2, "2025-02-10", ChannelType.HOSPITAL),
      simulationService.createPurchaseAction("H001", "D001", items3, "2025-03-10", ChannelType.HOSPITAL),
    ]);

    const result = simulationService.runSimulation(plan);

    console.log("\n=== 模拟结果总览 ===");
    console.log("初始状态 - 起付线已付:", result.initialState.annualDeductiblePaid);
    console.log("初始状态 - 已报销:", result.initialState.annualReimbursedAmount);
    console.log("初始状态 - 限额剩余:", result.initialState.annualLimitRemaining);

    result.steps.forEach((step, i) => {
      console.log(`\n第${i + 1}步:`);
      console.log("  状态前 - 起付线:", step.stateBefore.annualDeductiblePaid);
      console.log("  状态前 - 已报销:", step.stateBefore.annualReimbursedAmount);
      console.log("  扣起付线:", step.calculationResult?.deductibleAmount);
      console.log("  报销金额:", step.calculationResult?.reimbursableAmount);
      console.log("  状态后 - 起付线已付:", step.stateAfter.annualDeductiblePaid);
      console.log("  状态后 - 已报销:", step.stateAfter.annualReimbursedAmount);
      console.log("  状态后 - 限额剩余:", step.stateAfter.annualLimitRemaining);
    });

    console.log("\n最终状态 - 起付线已付:", result.finalState.annualDeductiblePaid);
    console.log("最终状态 - 已报销:", result.finalState.annualReimbursedAmount);
    console.log("最终状态 - 限额剩余:", result.finalState.annualLimitRemaining);

    expect(result.totalSteps).toBe(3);
    expect(result.successSteps).toBe(3);

    const step1 = result.steps[0];
    expect(step1.stateBefore.annualDeductiblePaid).toBe(0);
    expect(step1.calculationResult?.deductibleAmount).toBe(100);
    expect(step1.calculationResult?.annualDeductiblePaid).toBe(100);
    expect(step1.calculationResult?.deductibleRemaining).toBe(200);
    expect(step1.calculationResult?.reimbursableAmount).toBe(0);
    expect(step1.stateAfter.annualDeductiblePaid).toBe(100);

    const step2 = result.steps[1];
    expect(step2.stateBefore.annualDeductiblePaid).toBe(100);
    expect(step2.calculationResult?.deductibleAmount).toBe(200);
    expect(step2.calculationResult?.annualDeductiblePaid).toBe(300);
    expect(step2.calculationResult?.deductibleRemaining).toBe(0);
    expect(step2.calculationResult?.reimbursableAmount).toBe(50);
    expect(step2.stateAfter.annualDeductiblePaid).toBe(300);

    const step3 = result.steps[2];
    expect(step3.stateBefore.annualDeductiblePaid).toBe(300);
    expect(step3.calculationResult?.deductibleAmount).toBe(0);
    expect(step3.calculationResult?.annualDeductiblePaid).toBe(300);
    expect(step3.calculationResult?.deductibleRemaining).toBe(0);
    expect(step3.calculationResult?.reimbursableAmount).toBe(100);
    expect(step3.stateAfter.annualDeductiblePaid).toBe(300);

    expect(result.finalState.annualDeductiblePaid).toBe(300);
    expect(result.finalState.annualReimbursedAmount).toBe(150);
    expect(result.annualSummary.totalAmount).toBe(600);
    expect(result.annualSummary.reimbursableAmount).toBe(150);
  });

  test("模拟 - 退费后状态一致性", () => {
    const person = createTestPerson("S002");
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      { medicineId: "M001", medicineName: "硝苯地平缓释片", quantity: 1, unitPrice: 100, totalAmount: 100 },
    ];
    const items2: PurchaseItem[] = [
      { medicineId: "M001", medicineName: "硝苯地平缓释片", quantity: 3, unitPrice: 100, totalAmount: 300 },
    ];

    const plan = simulationService.buildPlan("S002", "退费边界测试", [
      simulationService.createPurchaseAction("H001", "D001", items1, "2025-01-10", ChannelType.HOSPITAL),
      simulationService.createPurchaseAction("H001", "D001", items2, "2025-02-10", ChannelType.HOSPITAL),
      simulationService.createRefundAction(0, "2025-02-15"),
    ]);

    const result = simulationService.runSimulation(plan);

    console.log("\n=== 退费模拟结果 ===");
    console.log("总步数:", result.totalSteps);
    console.log("成功步数:", result.successSteps);
    
    result.steps.forEach((step, i) => {
      console.log(`\n第${i + 1}步 (${step.action.type}):`);
      console.log("  状态前 - 起付线:", step.stateBefore.annualDeductiblePaid);
      console.log("  状态前 - 已报销:", step.stateBefore.annualReimbursedAmount);
      console.log("  扣起付线:", step.calculationResult?.deductibleAmount);
      console.log("  报销:", step.calculationResult?.reimbursableAmount);
      console.log("  状态后 - 起付线已付:", step.stateAfter.annualDeductiblePaid);
      console.log("  状态后 - 已报销:", step.stateAfter.annualReimbursedAmount);
      console.log("  状态后 - 限额剩余:", step.stateAfter.annualLimitRemaining);
    });

    console.log("\n最终状态 - 起付线已付:", result.finalState.annualDeductiblePaid);
    console.log("最终状态 - 已报销:", result.finalState.annualReimbursedAmount);
    console.log("最终状态 - 限额剩余:", result.finalState.annualLimitRemaining);

    console.log("\n年度汇总 - 总金额:", result.annualSummary.totalAmount);
    console.log("年度汇总 - 报销:", result.annualSummary.reimbursableAmount);
    console.log("年度汇总 - 记录数:", result.annualSummary.recordCount);

    expect(result.totalSteps).toBe(3);
    expect(result.successSteps).toBe(3);
    expect(result.finalState.annualDeductiblePaid).toBe(300);
    expect(result.finalState.annualReimbursedAmount).toBe(0);
    expect(result.annualSummary.recordCount).toBe(1);
    expect(result.annualSummary.totalAmount).toBe(300);
    expect(result.annualSummary.reimbursableAmount).toBe(0);

    const lastStep = result.steps[2];
    expect(lastStep.stateAfter.annualDeductiblePaid).toBe(result.finalState.annualDeductiblePaid);
    expect(lastStep.stateAfter.annualReimbursedAmount).toBe(result.finalState.annualReimbursedAmount);
    expect(lastStep.stateAfter.annualLimitRemaining).toBe(result.finalState.annualLimitRemaining);
  });
});
