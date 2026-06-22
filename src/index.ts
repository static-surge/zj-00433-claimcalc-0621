import { loadSampleData } from "./data/sampleData";
import { claimService } from "./services/ClaimService";
import { queryService } from "./services/QueryService";
import { simulationService } from "./services/SimulationService";
import { repository } from "./repository/DataRepository";
import {
  PurchaseItem,
  ChannelType,
  SimulationResult,
  SimulationStepResult,
} from "./types";

function printResult(title: string, result: any): void {
  console.log("\n" + "=".repeat(60));
  console.log(title);
  console.log("=".repeat(60));
  console.log(JSON.stringify(result, null, 2));
}

function main(): void {
  loadSampleData();
  console.log("门诊慢性病用药待遇核算系统 - 示例演示");
  console.log("========================================");

  console.log("\n【参保人员】");
  repository.getAllInsuredPersons().forEach((p) => {
    console.log(
      `  ${p.id}: ${p.name} (${p.insuranceType === "resident" ? "居民" : "职工"}) - 备案病种: ${p.diseaseRecords.map((d) => d.diseaseName).join(", ") || "无"}`,
    );
  });

  console.log("\n【药品目录】");
  repository.getAllMedicines().forEach((m) => {
    console.log(
      `  ${m.id}: ${m.name} - ￥${m.price}/${m.unit} - ${m.isSinglePayment ? "单独支付" : "普通"} - 适用: ${m.applicableDiseases.join(",")}`,
    );
  });

  console.log("\n【医疗机构】");
  repository.getAllInstitutions().forEach((i) => {
    console.log(
      `  ${i.id}: ${i.name} (${i.type === "hospital" ? "医院" : "药店"}) - ${i.isDesignated ? "定点" : "非定点"}`,
    );
  });

  const items1: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 2,
      unitPrice: 28.5,
      totalAmount: 57.0,
    },
    {
      medicineId: "M002",
      medicineName: "盐酸二甲双胍片",
      quantity: 3,
      unitPrice: 15.8,
      totalAmount: 47.4,
    },
  ];

  const result1 = claimService.registerPurchase(
    "PAT001",
    "H001",
    "D001",
    items1,
    "2025-06-01",
    ChannelType.HOSPITAL,
  );
  printResult(
    "场景一：张小明（居民医保，已备案高血压糖尿病）- 市一医院购药（首次，起付线内）",
    result1,
  );

  const items2: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 5,
      unitPrice: 28.5,
      totalAmount: 142.5,
    },
    {
      medicineId: "M005",
      medicineName: "复方丹参滴丸",
      quantity: 3,
      unitPrice: 35.6,
      totalAmount: 106.8,
    },
  ];

  const result2 = claimService.registerPurchase(
    "PAT001",
    "P001",
    "D001",
    items2,
    "2025-06-15",
    ChannelType.PHARMACY,
  );
  printResult(
    "场景二：张小明 - 同仁堂药店购药（超起付线，居民50%报销）",
    result2,
  );

  const items3: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 2,
      unitPrice: 28.5,
      totalAmount: 57.0,
    },
    {
      medicineId: "M006",
      medicineName: "维生素C片",
      quantity: 1,
      unitPrice: 8.5,
      totalAmount: 8.5,
    },
  ];

  const result3 = claimService.registerPurchase(
    "PAT001",
    "H001",
    "D003",
    items3,
    "2025-06-20",
    ChannelType.HOSPITAL,
  );
  printResult("场景三：张小明 - 用哮喘病种开药（未备案，全部自费）", result3);

  const items4: PurchaseItem[] = [
    {
      medicineId: "M004",
      medicineName: "布地奈德福莫特罗粉吸入剂",
      quantity: 2,
      unitPrice: 245.0,
      totalAmount: 490.0,
    },
  ];

  const result4 = claimService.registerPurchase(
    "PAT002",
    "H002",
    "D003",
    items4,
    "2025-06-05",
    ChannelType.HOSPITAL,
  );
  printResult(
    "场景四：李小红（职工医保，已备案哮喘）- 社区医院购药（职工70%报销）",
    result4,
  );

  const items5: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 5,
      unitPrice: 28.5,
      totalAmount: 142.5,
    },
  ];

  const result5 = claimService.registerPurchase(
    "PAT003",
    "H001",
    "D001",
    items5,
    "2025-06-10",
    ChannelType.HOSPITAL,
  );
  printResult("场景五：王小刚（居民医保，未备案任何病种）- 全部自费", result5);

  const items6: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 2,
      unitPrice: 28.5,
      totalAmount: 57.0,
    },
  ];

  const result6 = claimService.registerPurchase(
    "PAT001",
    "P002",
    "D001",
    items6,
    "2025-06-25",
    ChannelType.PHARMACY,
  );
  printResult("场景六：张小明 - 非定点药店购药（全部自费）", result6);

  const items7: PurchaseItem[] = [
    {
      medicineId: "M003",
      medicineName: "沙库巴曲缬沙坦钠片",
      quantity: 3,
      unitPrice: 198.0,
      totalAmount: 594.0,
    },
  ];

  const result7 = claimService.registerPurchase(
    "PAT001",
    "H001",
    "D001",
    items7,
    "2025-07-01",
    ChannelType.HOSPITAL,
  );
  printResult(
    "场景七：张小明 - 单独支付药品（沙库巴曲缬沙坦，60%报销）",
    result7,
  );

  const refundResult = claimService.refund(result7.recordId);
  printResult("场景八：退费 - 上述单独支付药品退费冲正", refundResult);

  const trajectory = queryService.getReimbursementTrajectory("PAT001");
  printResult("张小明 - 全年报销轨迹", trajectory);

  const annualSummary = queryService.getAnnualSummary("PAT001");
  printResult("张小明 - 年度汇总", annualSummary);

  const diseaseSummary = queryService.getDiseaseSummary("PAT001");
  printResult("张小明 - 按病种汇总", diseaseSummary);

  const medicineSummary = queryService.getMedicineSummary("PAT001");
  printResult("张小明 - 按药品汇总", medicineSummary);

  const institutionSummary = queryService.getInstitutionSummary("PAT001");
  printResult("张小明 - 按机构汇总", institutionSummary);

  console.log("\n\n" + "=".repeat(80));
  console.log(
    "【年度模拟演示】 - 为赵小美(职工医保，恶性肿瘤，已用￥1500)规划全年购药",
  );
  console.log("=".repeat(80));

  const planItems1: PurchaseItem[] = [
    {
      medicineId: "M007",
      medicineName: "厄洛替尼片",
      quantity: 2,
      unitPrice: 1280.0,
      totalAmount: 2560.0,
    },
  ];
  const planItems2: PurchaseItem[] = [
    {
      medicineId: "M007",
      medicineName: "厄洛替尼片",
      quantity: 2,
      unitPrice: 1280.0,
      totalAmount: 2560.0,
    },
  ];
  const planItems3: PurchaseItem[] = [
    {
      medicineId: "M007",
      medicineName: "厄洛替尼片",
      quantity: 2,
      unitPrice: 1280.0,
      totalAmount: 2560.0,
    },
  ];
  const planItems4: PurchaseItem[] = [
    {
      medicineId: "M007",
      medicineName: "厄洛替尼片",
      quantity: 2,
      unitPrice: 1280.0,
      totalAmount: 2560.0,
    },
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 3,
      unitPrice: 28.5,
      totalAmount: 85.5,
    },
  ];

  const annualPlan = simulationService.buildPlan(
    "PAT004",
    "赵小美2025年度购药节奏模拟",
    [
      simulationService.createPurchaseAction(
        "H001",
        "D005",
        planItems1,
        "2025-01-10",
        ChannelType.HOSPITAL,
      ),
      simulationService.createPurchaseAction(
        "H001",
        "D005",
        planItems2,
        "2025-04-10",
        ChannelType.HOSPITAL,
      ),
      simulationService.createRefundAction(1, "2025-04-15"),
      simulationService.createPurchaseAction(
        "H001",
        "D005",
        planItems3,
        "2025-07-10",
        ChannelType.HOSPITAL,
      ),
      simulationService.createPurchaseAction(
        "H001",
        "D005",
        planItems4,
        "2025-10-10",
        ChannelType.HOSPITAL,
      ),
    ],
  );

  const simResult: SimulationResult =
    simulationService.runSimulation(annualPlan);
  printSimulationResult("赵小美 - 全年购药模拟结果（含第2笔退费）", simResult);

  console.log("\n\n" + "=".repeat(80));
  console.log("【年度模拟对比】 - 张小明(居民医保)两种购药节奏对比");
  console.log("=".repeat(80));

  const rhythmA_items: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 10,
      unitPrice: 28.5,
      totalAmount: 285.0,
    },
    {
      medicineId: "M002",
      medicineName: "盐酸二甲双胍片",
      quantity: 10,
      unitPrice: 15.8,
      totalAmount: 158.0,
    },
  ];

  const rhythmA = simulationService.buildPlan(
    "PAT001",
    "集中采购 - 2次大额购药",
    [
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        rhythmA_items,
        "2025-01-15",
        ChannelType.HOSPITAL,
      ),
      simulationService.createPurchaseAction(
        "H001",
        "D001",
        rhythmA_items,
        "2025-07-15",
        ChannelType.HOSPITAL,
      ),
    ],
  );
  const rhythmAResult = simulationService.runSimulation(rhythmA);
  printSimulationResult("节奏A：集中2次大额采购", rhythmAResult);

  const rhythmB_monthly: PurchaseItem[] = [
    {
      medicineId: "M001",
      medicineName: "硝苯地平缓释片",
      quantity: 2,
      unitPrice: 28.5,
      totalAmount: 57.0,
    },
    {
      medicineId: "M002",
      medicineName: "盐酸二甲双胍片",
      quantity: 2,
      unitPrice: 15.8,
      totalAmount: 31.6,
    },
  ];

  const rhythmB = simulationService.buildPlan("PAT001", "分散采购 - 每月购药", [
    simulationService.createPurchaseAction(
      "H001",
      "D001",
      rhythmB_monthly,
      "2025-01-05",
      ChannelType.HOSPITAL,
    ),
    simulationService.createPurchaseAction(
      "H001",
      "D001",
      rhythmB_monthly,
      "2025-02-05",
      ChannelType.HOSPITAL,
    ),
    simulationService.createPurchaseAction(
      "H001",
      "D001",
      rhythmB_monthly,
      "2025-03-05",
      ChannelType.HOSPITAL,
    ),
    simulationService.createPurchaseAction(
      "P001",
      "D001",
      rhythmB_monthly,
      "2025-04-05",
      ChannelType.PHARMACY,
    ),
    simulationService.createPurchaseAction(
      "P001",
      "D001",
      rhythmB_monthly,
      "2025-05-05",
      ChannelType.PHARMACY,
    ),
    simulationService.createPurchaseAction(
      "P001",
      "D001",
      rhythmB_monthly,
      "2025-06-05",
      ChannelType.PHARMACY,
    ),
    simulationService.createPurchaseAction(
      "H001",
      "D001",
      rhythmB_monthly,
      "2025-07-05",
      ChannelType.HOSPITAL,
    ),
    simulationService.createPurchaseAction(
      "H001",
      "D001",
      rhythmB_monthly,
      "2025-08-05",
      ChannelType.HOSPITAL,
    ),
    simulationService.createPurchaseAction(
      "H001",
      "D001",
      rhythmB_monthly,
      "2025-09-05",
      ChannelType.HOSPITAL,
    ),
    simulationService.createPurchaseAction(
      "P001",
      "D001",
      rhythmB_monthly,
      "2025-10-05",
      ChannelType.PHARMACY,
    ),
    simulationService.createPurchaseAction(
      "P001",
      "D001",
      rhythmB_monthly,
      "2025-11-05",
      ChannelType.PHARMACY,
    ),
    simulationService.createPurchaseAction(
      "P001",
      "D001",
      rhythmB_monthly,
      "2025-12-05",
      ChannelType.PHARMACY,
    ),
  ]);
  const rhythmBResult = simulationService.runSimulation(rhythmB);
  printSimulationResult(
    "节奏B：分散12个月采购（含药店/医院切换）",
    rhythmBResult,
  );

  console.log("\n" + "=".repeat(80));
  console.log("【两种购药节奏对比汇总】");
  console.log("=".repeat(80));
  console.log(`  年度限额: ￥${rhythmAResult.annualLimit.toFixed(2)}`);
  console.log(`  起付线: ￥${rhythmAResult.deductible.toFixed(2)}`);
  console.log(``);
  console.log(`  【节奏A】集中采购2次:`);
  console.log(
    `    总费用: ￥${rhythmAResult.annualSummary.totalAmount.toFixed(2)}`,
  );
  console.log(
    `    报销: ￥${rhythmAResult.annualSummary.reimbursableAmount.toFixed(2)}`,
  );
  console.log(
    `    自付: ￥${rhythmAResult.annualSummary.selfPayAmount.toFixed(2)}`,
  );
  console.log(
    `    剩余限额: ￥${rhythmAResult.finalState.annualLimitRemaining.toFixed(2)}`,
  );
  console.log(``);
  console.log(`  【节奏B】分散12次采购:`);
  console.log(
    `    总费用: ￥${rhythmBResult.annualSummary.totalAmount.toFixed(2)}`,
  );
  console.log(
    `    报销: ￥${rhythmBResult.annualSummary.reimbursableAmount.toFixed(2)}`,
  );
  console.log(
    `    自付: ￥${rhythmBResult.annualSummary.selfPayAmount.toFixed(2)}`,
  );
  console.log(
    `    剩余限额: ￥${rhythmBResult.finalState.annualLimitRemaining.toFixed(2)}`,
  );
  const diff = (
    rhythmBResult.annualSummary.reimbursableAmount -
    rhythmAResult.annualSummary.reimbursableAmount
  ).toFixed(2);
  console.log(``);
  console.log(
    `  报销差额（B-A）: ￥${diff} - 节奏B因更晚触发年度限额可略有优势`,
  );
}

function printSimulationResult(title: string, sim: SimulationResult): void {
  console.log("\n" + "=".repeat(80));
  console.log(`📊 ${title}`);
  console.log("=".repeat(80));
  console.log(`参保人: ${sim.insuredPersonName} (${sim.insuredPersonId})`);
  console.log(
    `年度限额: ￥${sim.annualLimit.toFixed(2)}  |  起付线: ￥${sim.deductible.toFixed(2)}  |  报销比例: ${(sim.reimbursementRatio * 100).toFixed(0)}%`,
  );
  console.log(
    `初始状态: 已报销￥${sim.initialState.annualReimbursedAmount.toFixed(2)} | 起付线已付￥${sim.initialState.annualDeductiblePaid.toFixed(2)} | 剩余限额￥${sim.initialState.annualLimitRemaining.toFixed(2)}`,
  );
  console.log(
    `步骤统计: ${sim.successSteps}/${sim.totalSteps} 成功, ${sim.failedSteps} 失败`,
  );
  console.log("-".repeat(80));

  console.log("\n📋 逐笔模拟详情:");
  sim.steps.forEach((step: SimulationStepResult) => {
    const statusIcon = step.isSuccess ? "✅" : "❌";
    const stateB = step.stateBefore;
    const stateA = step.stateAfter;
    console.log(
      `\n  ${statusIcon} 第${step.stepIndex + 1}步: ${step.actionDescription}`,
    );
    if (!step.isSuccess && step.errorMessage) {
      console.log(`     ❗ 失败原因: ${step.errorMessage}`);
    }
    console.log(`     📍 状态变化:`);
    console.log(
      `        起付线: ￥${stateB.annualDeductiblePaid.toFixed(2)} → ￥${stateA.annualDeductiblePaid.toFixed(2)} (Δ ${step.deltaDeductible >= 0 ? "+" : ""}${step.deltaDeductible.toFixed(2)})`,
    );
    console.log(
      `        已报销: ￥${stateB.annualReimbursedAmount.toFixed(2)} → ￥${stateA.annualReimbursedAmount.toFixed(2)} (Δ ${step.deltaReimbursed >= 0 ? "+" : ""}${step.deltaReimbursed.toFixed(2)})`,
    );
    console.log(
      `        剩余限额: ￥${stateB.annualLimitRemaining.toFixed(2)} → ￥${stateA.annualLimitRemaining.toFixed(2)}`,
    );

    if (step.calculationResult) {
      const r = step.calculationResult;
      console.log(`     💰 核算结果:`);
      console.log(
        `        总费用: ￥${r.totalAmount.toFixed(2)}  |  报销: ￥${r.reimbursableAmount.toFixed(2)}  |  自付: ￥${r.selfPayAmount.toFixed(2)}`,
      );
      if (r.deductibleAmount > 0)
        console.log(`        扣起付线: ￥${r.deductibleAmount.toFixed(2)}`);
      if (r.nonReimbursableReasons.length > 0) {
        console.log(`        ⚠️  备注: ${r.nonReimbursableReasons.join("；")}`);
      }
    }
    if (step.notes.length > 0) {
      step.notes.forEach((n: string) => console.log(`        💡 ${n}`));
    }
  });

  console.log("\n" + "-".repeat(80));
  console.log(
    `📈 最终状态: 已报销￥${sim.finalState.annualReimbursedAmount.toFixed(2)} | 起付线已付￥${sim.finalState.annualDeductiblePaid.toFixed(2)} | 剩余限额￥${sim.finalState.annualLimitRemaining.toFixed(2)}`,
  );

  console.log("\n📊 模拟年度汇总:");
  console.log(`  购药次数: ${sim.annualSummary.recordCount} 次`);
  console.log(`  总费用: ￥${sim.annualSummary.totalAmount.toFixed(2)}`);
  console.log(
    `  医保报销: ￥${sim.annualSummary.reimbursableAmount.toFixed(2)}`,
  );
  console.log(`  个人自付: ￥${sim.annualSummary.selfPayAmount.toFixed(2)}`);

  if (sim.diseaseSummary.length > 0) {
    console.log("\n🏥 按病种汇总（模拟）:");
    sim.diseaseSummary.forEach((d: any) => {
      console.log(
        `  ${d.diseaseName}: ${d.recordCount}次 | ￥${d.totalAmount.toFixed(2)} | 报销￥${d.reimbursableAmount.toFixed(2)}`,
      );
    });
  }

  if (sim.medicineSummary.length > 0) {
    console.log("\n💊 按药品汇总（模拟）:");
    sim.medicineSummary.forEach((m: any) => {
      console.log(
        `  ${m.medicineName}: x${m.totalQuantity} | ￥${m.totalAmount.toFixed(2)} | 可报￥${m.reimbursableAmount.toFixed(2)}`,
      );
    });
  }

  if (sim.institutionSummary.length > 0) {
    console.log("\n🏢 按机构汇总（模拟）:");
    sim.institutionSummary.forEach((i: any) => {
      const type = i.institutionType === "hospital" ? "医院" : "药店";
      console.log(
        `  ${i.institutionName}(${type}): ${i.recordCount}次 | ￥${i.totalAmount.toFixed(2)} | 报销￥${i.reimbursableAmount.toFixed(2)}`,
      );
    });
  }

  console.log("\n🚶 报销轨迹条数: " + sim.trajectory.length);
}

main();
