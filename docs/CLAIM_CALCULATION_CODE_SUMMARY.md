# 慢病报销核算代码说明文档

## 一、项目架构总览

```
src/
├── engine/
│   └── ClaimCalculationEngine.ts    # 核算核心引擎（纯计算，无副作用）
├── services/
│   ├── ClaimService.ts              # 购药登记、退费、红冲服务
│   ├── QueryService.ts              # 查询统计服务
│   └── SimulationService.ts         # 模拟核算服务
├── repository/
│   └── DataRepository.ts            # 内存数据仓储
├── types/
│   └── index.ts                     # 类型定义
└── data/
    └── sampleData.ts                # 示例数据
```

---

## 二、各核算规则处理位置详解

### 2.1 未备案患者（病种未备案）

**处理位置**：
- 核算入口：[ClaimCalculationEngine.calculateWithState](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L39-L347) 第 104-107 行、第 118-120 行
- 明细级判定：[ClaimCalculationEngine.calculateItem](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L349-L428) 第 387-389 行

**处理逻辑**：
1. 在 `calculateWithState` 中先通过 `person.diseaseRecords.find(dr => dr.diseaseId === diseaseId && dr.isActive)` 查找是否有该活跃病种备案
2. 若无备案，设置 `diseaseNotRegistered = true`，并在全局 `globalNonReimbursableReasons` 中追加 `"病种未备案"`
3. 该标志传入 `calculateItem`，在明细级将 `isEligible = false`，所有药品金额计入 `nonReimbursableAmount`
4. **注意**：病种未备案是全局判定，会导致本次购药的所有明细全部自费

---

### 2.2 非定点机构

**处理位置**：
- 核算入口：[ClaimCalculationEngine.calculateWithState](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L39-L347) 第 122-124 行
- 明细级判定：[ClaimCalculationEngine.calculateItem](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L349-L428) 第 391-393 行

**处理逻辑**：
1. 检查 `institution.isDesignated`，若为 `false`，在全局原因列表中追加 `"非定点医疗机构"`
2. 该条件在 `calculateItem` 中同样设置 `isEligible = false`，所有药品全额自费
3. 与未备案患者类似，也是全局级别的否决条件

---

### 2.3 起付线（Deductible）

**处理位置**：
- 核心计算：[ClaimCalculationEngine.calculateWithState](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L39-L347) 第 151-178 行
- 累计更新（实时登记）：[ClaimService.updatePersonAnnualAmount](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L267-L284)
- 累计更新（退费重算）：[ClaimService.recalculateAllNormalRecords](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L225-L265)

**处理逻辑**：
1. 取参保人配置的 `person.deductible`（起付线标准）与已累计支付的 `annualDeductiblePaid` 计算差额 `deductibleToPay = max(0, deductible - annualDeductiblePaid)`
2. 起付线**仅适用于普通报销类药品**（`normalReimbursable`，即非单独支付）
3. 若差额 > 0：先从普通可报销基数中扣除 `deductibleAmount = min(deductibleToPay, normalReimbursable)` 作为本次自付的起付线部分，剩余部分 `remainingAfterDeductible` 才进入比例报销
4. 若差额 = 0（已达起付线）：普通可报销基数全部按比例报销
5. 单独支付药品（`isSinglePayment = true`）**不参与起付线扣除**，直接按自身比例报销

**关键变量**：
- `deductibleAmount`：本次扣减的起付线金额
- `annualDeductiblePaidAfter`：扣减后累计已付起付线（写回参保人）
- `deductibleRemaining`：本年度剩余起付线额度（= deductible - annualDeductiblePaidAfter）

---

### 2.4 报销比例

**处理位置**：
- 普通药品比例：[ClaimCalculationEngine.calculateWithState](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L39-L347) 第 166 行、第 174 行
- 单独支付药品比例：[ClaimCalculationEngine.calculateItem](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L349-L428) 第 396-400 行

**处理逻辑**：
1. **普通药品比例**：取 `person.reimbursementRatio`（参保人维度，如居民 0.5、职工 0.7），在起付线扣除后对剩余金额应用
   - `normalFinalReimbursable = remainingAfterDeductible * person.reimbursementRatio`
2. **单独支付药品比例**：取 `medicine.reimbursementRatio`（药品目录维度，如 0.6、0.7），若药品未配置则回退到参保人比例
   - 直接对药品总金额应用，不扣起付线：`singlePaymentReimbursable += reimbursableAmount * ratio`
3. 明细分配：在第 227-309 行，根据普通/单独支付各自的占比，将最终报销金额按权重分配到每条明细

---

### 2.5 年度限额

**处理位置**：
- 限额判定：[ClaimCalculationEngine.calculateWithState](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L39-L347) 第 195-217 行
- 写回参保人：同起付线，通过 `updatePersonAnnualAmount` 或 `recalculateAllNormalRecords`

**处理逻辑**：
1. 先计算理论报销总额 `finalReimbursable = normalFinalReimbursable + singlePaymentReimbursable`
2. 计算 `annualReimbursedAfterRaw = annualReimbursedAmount + finalReimbursable`
3. 若 `annualReimbursedAfterRaw > person.annualLimit`：
   - 超出部分 `overLimit` 从报销额中扣除，加到自付额
   - 在全局原因追加 `"超出年度限额"`
   - 实际报销额被截断到不超过年度限额
4. `annualLimitRemaining = max(0, annualLimit - annualReimbursedAfter)` 表示本年度剩余额度

---

### 2.6 单独支付

**处理位置**：
- 识别标记：[ClaimCalculationEngine.calculateItem](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L349-L428) 第 367 行
- 分类累计：[ClaimCalculationEngine.calculateWithState](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L39-L347) 第 114-116 行、第 139-148 行
- 独立计算：第 185-189 行、第 246-287 行

**处理逻辑**：
1. `medicine.isSinglePayment = true` 的药品被识别为单独支付
2. 在明细循环中，将可报销金额分别累加到 `normalReimbursable`（普通）与 `singlePaymentReimbursable`（单独支付）
3. 单独支付部分**不参与起付线扣除**，直接按药品配置的比例报销
4. 但**仍受年度限额约束**：限额判断是对普通+单独支付的合计进行截断，超出部分按比例在两类明细间分摊扣除（第 246-266 行的按比例分配逻辑）

---

### 2.7 退费冲正

**处理位置**：
- 退费（退款）：[ClaimService.refund](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L78-L163)
- 红冲（撤销）：[ClaimService.reverse](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L165-L223)
- 核心重算逻辑：[ClaimService.recalculateAllNormalRecords](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L225-L265)

**处理逻辑**：
1. 找到原记录，校验状态为 `RecordStatus.NORMAL`
2. 将原记录状态改为 `REFUNDED`（退费）或 `REVERSED`（红冲）
3. **关键步骤**：调用 `recalculateAllNormalRecords` 从初始状态 `personInitialStates` 开始，按购买日期顺序对所有 `NORMAL` 状态记录**重新逐条核算**：
   - 初始状态由 `ensureInitialState` 缓存，是该参保人首次登记前的快照
   - 使用 `engine.calculateWithState(recordId, ..., rollingState)` 传入滚动状态实现连贯累计
   - 每条重算后的记录的 `calculationResult` 会被写回购药记录
4. 重算完成后，最新累计值写回 `InsuredPerson`
5. 生成一条负向的冲正记录（数量、金额全部取反），状态为 `REFUNDED`/`REVERSED`，原因标记为 `"退费冲正"` 或 `"红冲撤销"`

**模拟服务中的退费**：[SimulationService.processRefundAction](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/SimulationService.ts#L295-L420) 同样采用「跳过被冲正步骤、从初始状态重算未被冲正的步骤」的思路，通过 `replayFromScratch` 机制实现整体重播。

---

## 三、累计数据更新机制

### 3.1 累计数据结构

`CalculationStateSnapshot`（定义见 [types/index.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/types/index.ts#L194-L198)）：

```typescript
interface CalculationStateSnapshot {
  annualDeductiblePaid: number;   // 本年度已支付起付线累计
  annualReimbursedAmount: number; // 本年度已报销金额累计
  annualLimitRemaining: number;   // 本年度剩余报销限额
}
```

该快照同时也作为 `InsuredPerson` 的三个持久化字段存在。

### 3.2 正常购药登记流程（正向）

调用链：`ClaimService.registerPurchase` → `engine.calculate` → `updatePersonAnnualAmount`

1. `calculate` 内部从仓储读取参保人当前 `annualDeductiblePaid` 和 `annualReimbursedAmount` 作为核算起点
2. 核算完成后返回结果，`updatePersonAnnualAmount` 将本次的 `deductibleAmount` 和 `reimbursableAmount` 增量累加到参保人

### 3.3 退费/红冲流程（逆向+重算）

调用链：`ClaimService.refund/reverse` → `recalculateAllNormalRecords`

1. `ensureInitialState` 缓存参保人**首次操作前**的初始累计值（幂等，只存一次）
2. 将所有 `NORMAL` 记录按 `purchaseDate` 升序排序
3. 滚动变量 `rollingState` 从初始值开始，逐条调用 `engine.calculateWithState` 覆盖传入
4. 每条记录重算后的 `calculationResult` 被写回，最终 `rollingState` 写回参保人

> **设计要点**：由于起付线与年度限额是累计依赖型规则，简单「原金额取反」会破坏中间记录的正确性（如冲正起付线未满时的第一笔会导致第二笔的起付线抵扣不再正确）。因此采用 **全量有效记录重算** 方案，保证所有中间累计口径严格一致。

---

## 四、查询统计对核算结果的复用

所有查询统计均通过 `QueryService` 暴露，其底层完全复用已落库的 `PurchaseRecord.calculationResult`，**不再二次调用核算引擎**。

### 4.1 各查询方法与复用字段

| 查询方法 | 数据来源 | 过滤条件 | 复用的核算字段 |
|---|---|---|---|
| [getReimbursementTrajectory](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L15-L41) | `repository.getPurchaseRecordsByInsuredPerson` | 全部记录（含退费/红冲） | 整条 `calculationResult`；对 REFUNDED 追加原因「已退费」，对 REVERSED 追加「已红冲」 |
| [getAnnualSummary](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L43-L66) | `repository.getActiveRecordsByInsuredPerson` | `status === NORMAL` | `totalAmount` / `reimbursableAmount` / `selfPayAmount` 逐条累加 |
| [getDiseaseSummary](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L68-L101) | 同上 | `status === NORMAL` | 按 `diseaseId` 分组，复用 `totalAmount` / `reimbursableAmount` / `selfPayAmount` |
| [getMedicineSummary](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L103-L140) | 同上 | `status === NORMAL` | 按 `medicineId` 分组，数量取 `PurchaseItem.quantity`，金额取 `detail.reimbursableAmount/selfPayAmount` |
| [getInstitutionSummary](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L142-L176) | 同上 | `status === NORMAL` | 按 `institutionId` 分组，复用 `totalAmount` / `reimbursableAmount` / `selfPayAmount` |

### 4.2 模拟服务中的统计复用

[SimulationService](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/SimulationService.ts) 在 `runSimulation` 的末尾（第 135-171 行）对仍然有效的模拟购药步骤做一次「重算聚合」，然后复用与 `QueryService` 同构的算法：

- `buildAnnualSummary` / `buildDiseaseSummary` / `buildMedicineSummary` / `buildInstitutionSummary`：与 QueryService 对应方法逐字段等价，仅输入源由仓储 `PurchaseRecord` 换成内存中的 `{calcResult, action}` 对。

### 4.3 统计口径一致性保证

1. 统计只对 `NORMAL` 状态记录求和（`getActiveRecordsByInsuredPerson` 过滤）
2. 退费/红冲触发 `recalculateAllNormalRecords` 会同步刷新所有剩余有效记录的 `calculationResult`，因此统计值与参保人累计字段天然一致
3. 单元测试 `claim.test.ts` 中第 1124-1295 行的「一致性测试」专门校验：重算后 `person.annualReimbursedAmount === summary.reimbursableAmount`、`person.annualLimit - person.annualReimbursedAmount === remainingResult.annualLimitRemaining` 等恒等式

---

## 五、核算数据流图

```mermaid
flowchart TD
    A[ClaimService.registerPurchase] --> B[claimEngine.calculateWithState]
    A_REFUND[ClaimService.refund/reverse] --> B_REFUND[recalculateAllNormalRecords]

    subgraph Engine[ClaimCalculationEngine.calculateWithState]
        B --> B1[读取参保人/机构/病种]
        B1 --> B1A{病种未备案?}
        B1 --> B1B{非定点机构?}
        B1A & B1B --> B2[逐明细 calculateItem]
        B2 --> B2A{药品目录/有效期<br/>适用病种/允许机构}
        B2A --> B2B[设置 isSinglePayment<br/>与 reimbursementRatio]
        B2B --> B2C[输出 normalReimbursable<br/>singlePaymentReimbursable]
        B2C --> B3[起付线扣除<br/>仅作用于普通类]
        B3 --> B4[比例报销<br/>普通用 person.ratio<br/>单独支付用 medicine.ratio]
        B4 --> B5[合计报销额 vs 年度限额<br/>超出部分截断并分摊]
        B5 --> B6[按权重分摊到各明细]
        B6 --> B7[输出 CalculationResult<br/>+ CalculationStateSnapshot]
    end

    B --> C[result 写入 PurchaseRecord.calculationResult]
    C --> D[ClaimService.updatePersonAnnualAmount<br/>增量累加 annualDeductiblePaid / annualReimbursedAmount]

    B_REFUND --> B_REFUND_A[标记原记录状态<br/>REFUNDED / REVERSED]
    B_REFUND_A --> B_REFUND_B[从 personInitialStates<br/>取初始累计快照]
    B_REFUND_B --> B_REFUND_C[按 purchaseDate 排序<br/>遍历所有 NORMAL 记录]
    B_REFUND_C -->|rollingState 传入| B
    B --> B_REFUND_D[写回每条记录的 calculationResult]
    B_REFUND_D --> B_REFUND_E[最终 rollingState<br/>写回 InsuredPerson]
    B_REFUND_E --> B_REFUND_F[生成负向冲正记录]

    D --> QS
    B_REFUND_E --> QS
    B_REFUND_F --> QS[(PurchaseRecord<br/>含 calculationResult)]

    subgraph Query[QueryService 全部复用 calculationResult]
        QS --> Q1[getReimbursementTrajectory<br/>含退费/红冲标记]
        QS --> Q2[getAnnualSummary]
        QS --> Q3[getDiseaseSummary]
        QS --> Q4[getMedicineSummary]
        QS --> Q5[getInstitutionSummary]
    end

    style Engine fill:#e1f5fe
    style Query fill:#e8f5e9
```

---

## 六、关键入口函数速查表

| 功能 | 入口函数 | 文件 |
|---|---|---|
| 购药核算（带累计） | `ClaimCalculationEngine.calculate` | [ClaimCalculationEngine.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L21-L37) |
| 购药核算（指定状态，可重放） | `ClaimCalculationEngine.calculateWithState` | [ClaimCalculationEngine.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/engine/ClaimCalculationEngine.ts#L39-L347) |
| 登记购药 | `ClaimService.registerPurchase` | [ClaimService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L31-L76) |
| 退费 | `ClaimService.refund` | [ClaimService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L78-L163) |
| 红冲 | `ClaimService.reverse` | [ClaimService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L165-L223) |
| 全量有效记录重算 | `ClaimService.recalculateAllNormalRecords` | [ClaimService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/ClaimService.ts#L225-L265) |
| 报销轨迹查询 | `QueryService.getReimbursementTrajectory` | [QueryService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L15-L41) |
| 年度汇总 | `QueryService.getAnnualSummary` | [QueryService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L43-L66) |
| 病种汇总 | `QueryService.getDiseaseSummary` | [QueryService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L68-L101) |
| 药品汇总 | `QueryService.getMedicineSummary` | [QueryService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L103-L140) |
| 机构汇总 | `QueryService.getInstitutionSummary` | [QueryService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/QueryService.ts#L142-L176) |
| 模拟核算 | `SimulationService.runSimulation` | [SimulationService.ts](file:///Users/huangding/Documents/SOLOCODE%203/0621/mbp/zj-00433-claimcalc-5/src/services/SimulationService.ts#L27-L200) |
