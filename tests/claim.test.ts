import {
  Disease,
  MedicineCatalog,
  MedicalInstitution,
  InsuredPerson,
  InsuranceType,
  ChannelType,
  PurchaseItem,
  SimulationPlan,
  SimulationPlanActionType,
} from "../src/types";
import { repository } from "../src/repository/DataRepository";
import { claimService } from "../src/services/ClaimService";
import { queryService } from "../src/services/QueryService";
import { simulationService } from "../src/services/SimulationService";

function setupTestData(): void {
  const diseases: Disease[] = [
    { id: "D001", name: "高血压", code: "I10", category: "心血管系统" },
    { id: "D002", name: "糖尿病", code: "E11", category: "内分泌代谢" },
    { id: "D003", name: "支气管哮喘", code: "J45", category: "呼吸系统" },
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
    {
      id: "P001",
      name: "同仁堂大药房",
      code: "PHARM001",
      type: ChannelType.PHARMACY,
      level: "连锁",
      isDesignated: true,
    },
    {
      id: "P002",
      name: "非定点药店",
      code: "PHARM002",
      type: ChannelType.PHARMACY,
      level: "单体",
      isDesignated: false,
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
      price: 30,
      isSinglePayment: false,
      effectiveDate: "2024-01-01",
      expiryDate: "2026-12-31",
      applicableDiseases: ["D001"],
      allowedInstitutions: ["H001", "P001"],
      reimbursementRatio: 0,
    },
    {
      id: "M002",
      name: "盐酸二甲双胍片",
      code: "YP002",
      specification: "0.5g*60片",
      unit: "盒",
      price: 20,
      isSinglePayment: false,
      effectiveDate: "2024-01-01",
      expiryDate: "2026-12-31",
      applicableDiseases: ["D002"],
      allowedInstitutions: ["H001", "P001"],
      reimbursementRatio: 0,
    },
    {
      id: "M003",
      name: "沙库巴曲缬沙坦钠片",
      code: "YP003",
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

function createResidentPerson(
  id: string,
  name: string,
  diseaseIds: string[],
): InsuredPerson {
  return {
    id,
    name,
    idCard: "test-" + id,
    insuranceType: InsuranceType.RESIDENT,
    annualReimbursedAmount: 0,
    annualDeductiblePaid: 0,
    annualLimit: 2000,
    deductible: 300,
    reimbursementRatio: 0.5,
    diseaseRecords: diseaseIds.map((did) => ({
      diseaseId: did,
      diseaseName: did,
      registeredAt: "2024-01-01",
      isActive: true,
    })),
  };
}

describe("ClaimCalculationEngine", () => {
  beforeEach(() => {
    setupTestData();
  });

  afterEach(() => {
    (repository as any).insuredPersons.clear();
    (repository as any).medicineCatalogs.clear();
    (repository as any).institutions.clear();
    (repository as any).purchaseRecords.clear();
    (repository as any).diseases.clear();
  });

  test("起付线内全部自付", () => {
    const person = createResidentPerson("P001", "测试人", ["D001"]);
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];

    const result = claimService.registerPurchase(
      "P001",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );

    expect(result.isSuccess).toBe(true);
    expect(result.totalAmount).toBe(150);
    expect(result.deductibleAmount).toBe(150);
    expect(result.annualDeductiblePaid).toBe(150);
    expect(result.deductibleRemaining).toBe(150);
    expect(result.reimbursableAmount).toBe(0);
    expect(result.selfPayAmount).toBe(150);

    const personAfter = repository.getInsuredPerson("P001")!;
    expect(personAfter.annualDeductiblePaid).toBe(result.annualDeductiblePaid);
    expect(personAfter.deductible - personAfter.annualDeductiblePaid).toBe(
      result.deductibleRemaining,
    );
  });

  test("超过起付线部分按比例报销（居民50%）", () => {
    const person = createResidentPerson("P002", "测试人2", ["D001"]);
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];
    const result1 = claimService.registerPurchase(
      "P002",
      "H001",
      "D001",
      items1,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );
    expect(result1.deductibleAmount).toBe(300);
    expect(result1.annualDeductiblePaid).toBe(300);
    expect(result1.deductibleRemaining).toBe(0);

    const items2: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];
    const result = claimService.registerPurchase(
      "P002",
      "H001",
      "D001",
      items2,
      "2025-06-15",
      ChannelType.HOSPITAL,
    );

    expect(result.isSuccess).toBe(true);
    expect(result.deductibleAmount).toBe(0);
    expect(result.annualDeductiblePaid).toBe(300);
    expect(result.deductibleRemaining).toBe(0);
    expect(result.reimbursableAmount).toBe(150);
    expect(result.selfPayAmount).toBe(150);

    const personAfter = repository.getInsuredPerson("P002")!;
    expect(personAfter.annualDeductiblePaid).toBe(result.annualDeductiblePaid);
    expect(personAfter.deductible - personAfter.annualDeductiblePaid).toBe(
      result.deductibleRemaining,
    );
  });

  test("未备案病种全部自费", () => {
    const person = createResidentPerson("P003", "测试人3", []);
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];

    const result = claimService.registerPurchase(
      "P003",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );

    expect(result.isSuccess).toBe(true);
    expect(result.reimbursableAmount).toBe(0);
    expect(result.selfPayAmount).toBe(150);
    expect(result.nonReimbursableReasons).toContain("病种未备案");
  });

  test("非定点机构全部自费", () => {
    const person = createResidentPerson("P004", "测试人4", ["D001"]);
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];

    const result = claimService.registerPurchase(
      "P004",
      "P002",
      "D001",
      items,
      "2025-06-01",
      ChannelType.PHARMACY,
    );

    expect(result.isSuccess).toBe(true);
    expect(result.reimbursableAmount).toBe(0);
    expect(result.selfPayAmount).toBe(150);
    expect(result.nonReimbursableReasons).toContain("非定点医疗机构");
  });

  test("药品不适用病种不予报销", () => {
    const person = createResidentPerson("P005", "测试人5", ["D001", "D002"]);
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
      {
        medicineId: "M002",
        medicineName: "盐酸二甲双胍片",
        quantity: 5,
        unitPrice: 20,
        totalAmount: 100,
      },
    ];

    const result = claimService.registerPurchase(
      "P005",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );

    expect(result.isSuccess).toBe(true);
    expect(result.details[0].baseReimbursableAmount).toBe(150);
    expect(result.details[0].reimbursableAmount).toBe(0);
    expect(result.details[1].reimbursableAmount).toBe(0);
    expect(result.details[1].nonReimbursableReasons).toContain(
      "药品不适用该病种",
    );
  });

  test("单独支付药品按单独比例报销", () => {
    const person = createResidentPerson("P006", "测试人6", ["D001"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M003",
        medicineName: "沙库巴曲缬沙坦钠片",
        quantity: 5,
        unitPrice: 200,
        totalAmount: 1000,
      },
    ];

    const result = claimService.registerPurchase(
      "P006",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );

    expect(result.isSuccess).toBe(true);
    expect(result.details[0].isSinglePayment).toBe(true);
    expect(result.details[0].reimbursementRatio).toBe(0.6);
    expect(result.reimbursableAmount).toBe(600);
  });

  test("退费后金额回滚", () => {
    const person = createResidentPerson("P007", "测试人7", ["D001"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const result = claimService.registerPurchase(
      "P007",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );
    expect(result.reimbursableAmount).toBe(150);

    const personAfter = repository.getInsuredPerson("P007");
    expect(personAfter?.annualReimbursedAmount).toBe(150);

    const refundResult = claimService.refund(result.recordId);
    expect(refundResult).not.toBeNull();
    expect(refundResult?.reimbursableAmount).toBe(-150);

    const personAfterRefund = repository.getInsuredPerson("P007");
    expect(personAfterRefund?.annualReimbursedAmount).toBe(0);
  });

  test("年度限额限制", () => {
    const person = createResidentPerson("P008", "测试人8", ["D001"]);
    person.annualDeductiblePaid = 300;
    person.annualReimbursedAmount = 1900;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const result = claimService.registerPurchase(
      "P008",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );

    expect(result.isSuccess).toBe(true);
    expect(result.annualReimbursedAfter).toBe(2000);
    expect(result.annualLimitRemaining).toBe(0);
    expect(result.nonReimbursableReasons).toContain("超出年度限额");
  });

  test("年度汇总统计正确", () => {
    const person = createResidentPerson("P009", "测试人9", ["D001"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    claimService.registerPurchase(
      "P009",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );
    claimService.registerPurchase(
      "P009",
      "H001",
      "D001",
      items,
      "2025-06-15",
      ChannelType.HOSPITAL,
    );

    const summary = queryService.getAnnualSummary("P009");

    expect(summary.totalAmount).toBe(600);
    expect(summary.reimbursableAmount).toBe(300);
    expect(summary.recordCount).toBe(2);
  });

  test("按病种汇总统计正确", () => {
    const person = createResidentPerson("P010", "测试人10", ["D001", "D002"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];
    claimService.registerPurchase(
      "P010",
      "H001",
      "D001",
      items1,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );

    const items2: PurchaseItem[] = [
      {
        medicineId: "M002",
        medicineName: "盐酸二甲双胍片",
        quantity: 5,
        unitPrice: 20,
        totalAmount: 100,
      },
    ];
    claimService.registerPurchase(
      "P010",
      "H001",
      "D002",
      items2,
      "2025-06-02",
      ChannelType.HOSPITAL,
    );

    const summary = queryService.getDiseaseSummary("P010");

    expect(summary.length).toBe(2);
    const d001 = summary.find((d) => d.diseaseId === "D001");
    const d002 = summary.find((d) => d.diseaseId === "D002");
    expect(d001?.totalAmount).toBe(150);
    expect(d001?.reimbursableAmount).toBe(75);
    expect(d002?.totalAmount).toBe(100);
    expect(d002?.reimbursableAmount).toBe(50);
  });

  test("退费后统计不计入", () => {
    const person = createResidentPerson("P011", "测试人11", ["D001"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const result = claimService.registerPurchase(
      "P011",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );

    const summaryBefore = queryService.getAnnualSummary("P011");
    expect(summaryBefore.recordCount).toBe(1);
    expect(summaryBefore.reimbursableAmount).toBe(150);

    claimService.refund(result.recordId);

    const summaryAfter = queryService.getAnnualSummary("P011");
    expect(summaryAfter.recordCount).toBe(0);
    expect(summaryAfter.reimbursableAmount).toBe(0);
  });

  test("报销轨迹包含所有记录", () => {
    const person = createResidentPerson("P012", "测试人12", ["D001"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];

    const result = claimService.registerPurchase(
      "P012",
      "H001",
      "D001",
      items,
      "2025-06-01",
      ChannelType.HOSPITAL,
    );

    claimService.refund(result.recordId);

    const trajectory = queryService.getReimbursementTrajectory("P012");
    expect(trajectory.length).toBe(2);
  });
});

describe("AnnualSimulation", () => {
  beforeEach(() => {
    setupTestData();
  });

  afterEach(() => {
    (repository as any).insuredPersons.clear();
    (repository as any).medicineCatalogs.clear();
    (repository as any).institutions.clear();
    (repository as any).purchaseRecords.clear();
    (repository as any).diseases.clear();
  });

  test("单步购药模拟 - 起付线内", () => {
    const person = createResidentPerson("S001", "模拟人1", ["D001"]);
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];

    const plan = simulationService.buildPlan("S001", "单步起付线测试", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items,
        "2025-01-15",
        ChannelType.HOSPITAL,
      ),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.totalSteps).toBe(1);
    expect(result.successSteps).toBe(1);
    expect(result.steps[0].calculationResult).not.toBeNull();
    expect(result.steps[0].calculationResult?.totalAmount).toBe(150);
    expect(result.steps[0].stateBefore.annualDeductiblePaid).toBe(0);
    expect(result.steps[0].stateAfter.annualDeductiblePaid).toBe(150);
    expect(result.steps[0].deltaDeductible).toBe(150);
    expect(result.finalState.annualReimbursedAmount).toBe(0);
    expect(result.annualSummary.recordCount).toBe(1);
  });

  test("多步购药模拟 - 逐步跨过起付线", () => {
    const person = createResidentPerson("S002", "模拟人2", ["D001"]);
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];
    const items2: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const plan = simulationService.buildPlan("S002", "多步跨过起付线", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items1,
        "2025-01-15",
        ChannelType.HOSPITAL,
      ),
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items2,
        "2025-02-15",
        ChannelType.HOSPITAL,
      ),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.totalSteps).toBe(2);
    expect(result.successSteps).toBe(2);

    const step1 = result.steps[0];
    expect(step1.stateBefore.annualDeductiblePaid).toBe(0);
    expect(step1.stateAfter.annualDeductiblePaid).toBe(300);
    expect(step1.calculationResult?.reimbursableAmount).toBe(0);

    const step2 = result.steps[1];
    expect(step2.stateBefore.annualDeductiblePaid).toBe(300);
    expect(step2.calculationResult?.deductibleAmount).toBe(0);
    expect(step2.calculationResult?.reimbursableAmount).toBe(150);
    expect(step2.deltaReimbursed).toBe(150);

    expect(result.finalState.annualReimbursedAmount).toBe(150);
    expect(result.annualSummary.totalAmount).toBe(600);
    expect(result.annualSummary.reimbursableAmount).toBe(150);
  });

  test("模拟 - 单独支付药品不扣起付线", () => {
    const person = createResidentPerson("S003", "模拟人3", ["D001"]);
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M003",
        medicineName: "沙库巴曲缬沙坦钠片",
        quantity: 5,
        unitPrice: 200,
        totalAmount: 1000,
      },
    ];

    const plan = simulationService.buildPlan("S003", "单独支付模拟", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items,
        "2025-01-15",
        ChannelType.HOSPITAL,
      ),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.successSteps).toBe(1);
    const step = result.steps[0];
    expect(step.calculationResult?.deductibleAmount).toBe(0);
    expect(step.calculationResult?.reimbursableAmount).toBe(600);
    expect(step.stateAfter.annualDeductiblePaid).toBe(0);
    expect(step.notes.some((n: string) => n.includes("单独支付"))).toBe(true);
  });

  test("模拟 - 触发年度限额", () => {
    const person = createResidentPerson("S004", "模拟人4", ["D001"]);
    person.annualDeductiblePaid = 300;
    person.annualReimbursedAmount = 1900;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const plan = simulationService.buildPlan("S004", "年度限额模拟", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items,
        "2025-06-01",
        ChannelType.HOSPITAL,
      ),
    ]);

    const result = simulationService.runSimulation(plan);
    const step = result.steps[0];

    expect(step.calculationResult?.annualLimitRemaining).toBe(0);
    expect(step.calculationResult?.annualReimbursedAfter).toBe(2000);
    expect(step.notes.some((n: string) => n.includes("年度限额"))).toBe(true);
  });

  test("模拟 - 购药后再退费", () => {
    const person = createResidentPerson("S005", "模拟人5", ["D001"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const plan = simulationService.buildPlan("S005", "购药退费模拟", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items,
        "2025-06-01",
        ChannelType.HOSPITAL,
      ),
      simulationService.createRefundAction(0, "2025-06-05"),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.totalSteps).toBe(2);
    expect(result.successSteps).toBe(2);

    const step1 = result.steps[0];
    expect(step1.calculationResult?.reimbursableAmount).toBe(150);
    expect(step1.stateAfter.annualReimbursedAmount).toBe(150);

    const step2 = result.steps[1];
    expect(step2.action.type).toBe(SimulationPlanActionType.REFUND);
    expect(step2.calculationResult?.reimbursableAmount).toBe(-150);
    expect(step2.stateAfter.annualReimbursedAmount).toBe(0);
    expect(step2.deltaReimbursed).toBe(-150);

    expect(result.finalState.annualReimbursedAmount).toBe(0);
    expect(result.annualSummary.recordCount).toBe(0);
    expect(result.trajectory.length).toBe(2);
  });

  test("模拟 - 按病种汇总统计", () => {
    const person = createResidentPerson("S006", "模拟人6", ["D001", "D002"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];
    const items2: PurchaseItem[] = [
      {
        medicineId: "M002",
        medicineName: "盐酸二甲双胍片",
        quantity: 5,
        unitPrice: 20,
        totalAmount: 100,
      },
    ];

    const plan = simulationService.buildPlan("S006", "病种汇总模拟", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items1,
        "2025-01-15",
        ChannelType.HOSPITAL,
      ),
      simulationService.createPurchaseAction(
        "H001",
        "D002",
        items2,
        "2025-02-15",
        ChannelType.HOSPITAL,
      ),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.diseaseSummary.length).toBe(2);
    const d001 = result.diseaseSummary.find((d: any) => d.diseaseId === "D001");
    const d002 = result.diseaseSummary.find((d: any) => d.diseaseId === "D002");
    expect(d001?.totalAmount).toBe(150);
    expect(d001?.reimbursableAmount).toBe(75);
    expect(d002?.totalAmount).toBe(100);
    expect(d002?.reimbursableAmount).toBe(50);
  });

  test("模拟 - 按药品和机构汇总", () => {
    const person = createResidentPerson("S007", "模拟人7", ["D001"]);
    person.annualDeductiblePaid = 300;
    repository.addInsuredPerson(person);

    const items1: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];
    const items2: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];

    const plan = simulationService.buildPlan("S007", "药品机构汇总", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items1,
        "2025-01-15",
        ChannelType.HOSPITAL,
      ),
      simulationService.createPurchaseAction(
        "P001",
        "D001",
        items2,
        "2025-02-15",
        ChannelType.PHARMACY,
      ),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.medicineSummary.length).toBe(1);
    expect(result.medicineSummary[0].totalQuantity).toBe(15);
    expect(result.medicineSummary[0].totalAmount).toBe(450);

    expect(result.institutionSummary.length).toBe(2);
    const h001 = result.institutionSummary.find(
      (i: any) => i.institutionId === "H001",
    );
    const p001 = result.institutionSummary.find(
      (i: any) => i.institutionId === "P001",
    );
    expect(h001?.recordCount).toBe(1);
    expect(h001?.totalAmount).toBe(300);
    expect(p001?.recordCount).toBe(1);
    expect(p001?.totalAmount).toBe(150);
  });

  test("模拟 - 非定点机构全自费", () => {
    const person = createResidentPerson("S008", "模拟人8", ["D001"]);
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 5,
        unitPrice: 30,
        totalAmount: 150,
      },
    ];

    const plan = simulationService.buildPlan("S008", "非定点模拟", [
      simulationService.createPurchaseAction(
        "P002",
        "D001",
        items,
        "2025-01-15",
        ChannelType.PHARMACY,
      ),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.successSteps).toBe(1);
    const step = result.steps[0];
    expect(step.calculationResult?.reimbursableAmount).toBe(0);
    expect(step.calculationResult?.selfPayAmount).toBe(150);
    expect(step.stateAfter.annualDeductiblePaid).toBe(0);
  });

  test("模拟 - 退费后年度限额恢复", () => {
    const person = createResidentPerson("S009", "模拟人9", ["D001"]);
    person.annualDeductiblePaid = 300;
    person.annualReimbursedAmount = 1900;
    repository.addInsuredPerson(person);

    const items: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const plan = simulationService.buildPlan("S009", "限额恢复模拟", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        items,
        "2025-06-01",
        ChannelType.HOSPITAL,
      ),
      simulationService.createRefundAction(0, "2025-06-10"),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.steps[0].stateAfter.annualLimitRemaining).toBe(0);
    expect(result.steps[1].stateAfter.annualLimitRemaining).toBeGreaterThan(0);
    expect(
      result.steps[1].notes.some((n: string) => n.includes("恢复可用")),
    ).toBe(true);
  });

  test("模拟 - 冲正中间记录：后续记录被重新核算（起付线场景）", () => {
    const person = createResidentPerson("S010", "模拟人10", ["D001"]);
    repository.addInsuredPerson(person);

    const itemsA: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];
    const itemsB: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const plan = simulationService.buildPlan("S010", "冲正中间-起付线", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        itemsA,
        "2025-05-01",
        ChannelType.HOSPITAL,
      ),
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        itemsB,
        "2025-05-15",
        ChannelType.HOSPITAL,
      ),
      simulationService.createRefundAction(0, "2025-05-20"),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.totalSteps).toBe(3);
    expect(result.successSteps).toBe(3);

    const step1Before = result.steps[1].stateBefore;
    const step1After = result.steps[1].stateAfter;

    expect(step1Before.annualDeductiblePaid).toBe(300);
    expect(step1After.annualDeductiblePaid).toBe(300);
    expect(result.steps[1].calculationResult?.reimbursableAmount).toBe(150);
    expect(result.steps[1].calculationResult?.deductibleAmount).toBe(0);

    const step2After = result.steps[2].stateAfter;
    expect(step2After.annualDeductiblePaid).toBe(300);
    expect(step2After.annualReimbursedAmount).toBe(0);

    expect(result.finalState.annualReimbursedAmount).toBe(0);
    expect(result.finalState.annualDeductiblePaid).toBe(300);

    expect(result.annualSummary.recordCount).toBe(1);
    expect(result.annualSummary.totalAmount).toBe(300);
    expect(result.annualSummary.reimbursableAmount).toBe(0);
    expect(result.annualSummary.selfPayAmount).toBe(300);
  });

  test("模拟 - 冲正中间记录：后续记录重新核算（年度限额场景）", () => {
    const person = createResidentPerson("S011", "模拟人11", ["D001"]);
    person.annualDeductiblePaid = 300;
    person.annualReimbursedAmount = 1850;
    repository.addInsuredPerson(person);

    const itemsA: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];
    const itemsB: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const plan = simulationService.buildPlan("S011", "冲正中间-限额", [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        itemsA,
        "2025-05-01",
        ChannelType.HOSPITAL,
      ),
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        itemsB,
        "2025-05-15",
        ChannelType.HOSPITAL,
      ),
      simulationService.createRefundAction(0, "2025-05-20"),
    ]);

    const result = simulationService.runSimulation(plan);

    expect(result.totalSteps).toBe(3);
    expect(result.successSteps).toBe(3);

    const step1Before = result.steps[1].stateBefore;
    const step1After = result.steps[1].stateAfter;

    expect(step1Before.annualReimbursedAmount).toBe(2000);
    expect(step1After.annualReimbursedAmount).toBe(2000);
    expect(step1After.annualLimitRemaining).toBe(0);
    expect(result.steps[1].calculationResult?.nonReimbursableReasons).toContain(
      "超出年度限额",
    );

    const step2After = result.steps[2].stateAfter;
    expect(step2After.annualReimbursedAmount).toBe(2000);
    expect(step2After.annualLimitRemaining).toBe(0);

    expect(result.finalState.annualReimbursedAmount).toBe(2000);
    expect(result.annualSummary.recordCount).toBe(1);
    expect(result.annualSummary.reimbursableAmount).toBe(150);
    expect(result.annualSummary.selfPayAmount).toBe(150);
  });

  test("真实ClaimService - 多次购药叠加退费后口径一致", () => {
    const person = createResidentPerson("P999", "一致性测试", ["D001"]);
    repository.addInsuredPerson(person);

    const itemsA: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];
    const itemsB: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const resultA = claimService.registerPurchase(
      "P999",
      "H001",
      "D001",
      itemsA,
      "2025-05-01",
      ChannelType.HOSPITAL,
    );
    expect(resultA.deductibleAmount).toBe(300);
    expect(resultA.reimbursableAmount).toBe(0);

    const resultB = claimService.registerPurchase(
      "P999",
      "H001",
      "D001",
      itemsB,
      "2025-05-15",
      ChannelType.HOSPITAL,
    );
    expect(resultB.deductibleAmount).toBe(0);
    expect(resultB.reimbursableAmount).toBe(150);
    expect(resultB.selfPayAmount).toBe(150);

    const personBeforeRefund = repository.getInsuredPerson("P999")!;
    expect(personBeforeRefund.annualDeductiblePaid).toBe(300);
    expect(personBeforeRefund.annualReimbursedAmount).toBe(150);

    const summaryBefore = queryService.getAnnualSummary("P999");
    expect(summaryBefore.totalAmount).toBe(600);
    expect(summaryBefore.reimbursableAmount).toBe(150);
    expect(summaryBefore.selfPayAmount).toBe(450);
    expect(summaryBefore.recordCount).toBe(2);

    claimService.refund(resultA.recordId);

    const personAfterRefund = repository.getInsuredPerson("P999")!;
    expect(personAfterRefund.annualDeductiblePaid).toBe(300);
    expect(personAfterRefund.annualReimbursedAmount).toBe(0);

    const records = repository.getActiveRecordsByInsuredPerson("P999");
    expect(records.length).toBe(1);
    const remainingResult = records[0].calculationResult!;
    expect(remainingResult.deductibleAmount).toBe(300);
    expect(remainingResult.reimbursableAmount).toBe(0);
    expect(remainingResult.selfPayAmount).toBe(300);

    const summaryAfter = queryService.getAnnualSummary("P999");
    expect(summaryAfter.totalAmount).toBe(300);
    expect(summaryAfter.reimbursableAmount).toBe(0);
    expect(summaryAfter.selfPayAmount).toBe(300);
    expect(summaryAfter.recordCount).toBe(1);

    const diseaseSummary = queryService.getDiseaseSummary("P999");
    expect(diseaseSummary.length).toBe(1);
    expect(diseaseSummary[0].totalAmount).toBe(300);
    expect(diseaseSummary[0].reimbursableAmount).toBe(0);
    expect(diseaseSummary[0].selfPayAmount).toBe(300);

    const medicineSummary = queryService.getMedicineSummary("P999");
    expect(medicineSummary.length).toBe(1);
    expect(medicineSummary[0].totalAmount).toBe(300);
    expect(medicineSummary[0].reimbursableAmount).toBe(0);
    expect(medicineSummary[0].selfPayAmount).toBe(300);

    const institutionSummary = queryService.getInstitutionSummary("P999");
    expect(institutionSummary.length).toBe(1);
    expect(institutionSummary[0].totalAmount).toBe(300);
    expect(institutionSummary[0].reimbursableAmount).toBe(0);
    expect(institutionSummary[0].selfPayAmount).toBe(300);

    expect(personAfterRefund.annualReimbursedAmount).toBe(
      summaryAfter.reimbursableAmount,
    );
    expect(
      personAfterRefund.annualLimit - personAfterRefund.annualReimbursedAmount,
    ).toBe(remainingResult.annualLimitRemaining);
  });

  test("真实ClaimService - 年度限额场景退费后所有口径同步恢复", () => {
    const person = createResidentPerson("P998", "限额退费测试", ["D001"]);
    person.annualDeductiblePaid = 300;
    person.annualReimbursedAmount = 1700;
    repository.addInsuredPerson(person);

    const itemsA: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];
    const itemsB: PurchaseItem[] = [
      {
        medicineId: "M001",
        medicineName: "硝苯地平缓释片",
        quantity: 10,
        unitPrice: 30,
        totalAmount: 300,
      },
    ];

    const resultA = claimService.registerPurchase(
      "P998",
      "H001",
      "D001",
      itemsA,
      "2025-05-01",
      ChannelType.HOSPITAL,
    );
    expect(resultA.reimbursableAmount).toBe(150);
    expect(resultA.annualReimbursedAfter).toBe(1850);
    expect(resultA.annualLimitRemaining).toBe(150);

    const resultB = claimService.registerPurchase(
      "P998",
      "H001",
      "D001",
      itemsB,
      "2025-05-15",
      ChannelType.HOSPITAL,
    );
    expect(resultB.reimbursableAmount).toBe(150);
    expect(resultB.annualReimbursedAfter).toBe(2000);
    expect(resultB.annualLimitRemaining).toBe(0);

    claimService.refund(resultA.recordId);

    const personAfter = repository.getInsuredPerson("P998")!;
    expect(personAfter.annualReimbursedAmount).toBe(1850);
    expect(personAfter.annualLimit - personAfter.annualReimbursedAmount).toBe(
      150,
    );

    const summary = queryService.getAnnualSummary("P998");
    expect(summary.reimbursableAmount).toBe(150);
    expect(summary.selfPayAmount).toBe(150);
    expect(summary.totalAmount).toBe(300);

    const records = repository.getActiveRecordsByInsuredPerson("P998");
    expect(records[0].calculationResult!.annualLimitRemaining).toBe(150);
    expect(records[0].calculationResult!.reimbursableAmount).toBe(150);
    expect(records[0].calculationResult!.selfPayAmount).toBe(150);

    expect(personAfter.annualReimbursedAmount).toBe(
      1700 + summary.reimbursableAmount,
    );
  });
});
