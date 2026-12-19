# 六芯控制板与面板

这里是 PinWeave 原创的**网络记录测试夹具**。工程目录包含最小 .eprj3 索引和 .epcb2 记录子集，.ioc 只保留要核对的字段。没有器件库实体、完整原理图、铜线和制造几何。不得直接制板或当作通过 DRC 的整板。使用 `node scripts/make-samples.mjs` 可重复生成固定示例。真实编辑器工程另见 [RA6E2 复验](../docs/real-board.md)。

J1 接控制板，J2 接显示面板。线号沿用控制板视角。两端 MCU 用 STM32F103x8 的 LQFP48 引脚示范，[ST 数据手册图 8 和引脚定义表](https://www.st.com/resource/en/datasheet/stm32f103c8.pdf#page=26)可复核 18/PB0、19/PB1、30/PA9、31/PA10。控制板 TX 从 U1.30 经显式声明的 R1 连接至插座，另一端要到 U2.31。其余电路不属于检查范围。这里声明的是路径，用途不推导串联电阻值。

在仓库根目录运行 `node pinweave.mjs check examples/swap.json`。更换文件名可跑下表全部案例。

| 输入 | 总结论 / 退出码 | 应观察到的现象 |
| --- | --- | --- |
| good.json | PASS / 0 | 6 根线符合约定 |
| swap.json | FAIL / 1 | 改板后沿用旧线，左 2、3 针对调。TX、RX 错，回放候选表通过 |
| fixed.json | PASS / 0 | PCB 与 swap 相同，仅同步线束表 |
| rename.json | PASS / 0 | 只改控制板网名 |
| chip.json | FAIL / 1 | 插座网名未动，但 U1.30 和 U1.31 换网 |
| stale.json | FAIL / 1 | 板和线都没改，PA9.Signal 与预期不一致 |
| unknown.json | REVIEW / 2 | 缺 PA10 配置，不给换位方案 |
| rail.json | FAIL / 1 | 供电和地错接，阻止换位 |
| lost.json | FAIL / 1 | 缺 WAKE 线，列出未覆盖针 |
| clash.json | FAIL / 1 | 右端 2 针被重复占用 |
| merge.json | FAIL / 1 | 两个原本独立的信号端点共网 |

在副本中把 straight.csv 中 TX 和 RX 左端的针号互换，再跑 swap.json。也可以自由编辑其他端子、IO 分配或映射表，实际结论由正式解析器重算。
