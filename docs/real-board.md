# 独立工程复验 · RA6E2

源文件在嘉立创 [easyeda/easyeda-viewer 的 RA6E2 文件夹](https://github.com/easyeda/easyeda-viewer/tree/6afb7258e8e46bd636240e8113a48a883f9488f8/samples/RA6E2-eprj3)。只取指定提交的索引和 pcb 目录，保留 LF 换行。PinWeave 不捆绑第三方工程。

```sh
git -c core.autocrlf=false clone --filter=blob:none --no-checkout https://github.com/easyeda/easyeda-viewer.git local/viewer
git -C local/viewer -c core.autocrlf=false checkout 6afb7258e8e46bd636240e8113a48a883f9488f8 -- samples/RA6E2-eprj3
node pinweave.mjs inspect local/viewer/samples/RA6E2-eprj3/RA6E2.eprj3
node pinweave.mjs trace local/viewer/samples/RA6E2-eprj3/RA6E2.eprj3 --pcb PCB1 --from H1 --to U1
node scripts/verify-ra6e2.mjs local/viewer/samples/RA6E2-eprj3/RA6E2.eprj3
```

索引中 pcb_count 为 0。实际 profile.pcbs 中有四项，因此要先列板再选板，逐份检查文档头 UUID。PCB1 的开头有符号、封装等库记录，PCB 正文到第 3417 行才开始。

| 板名 | H1.2 → U1.24 的行号 | H1.3 → U1.25 的行号 | 分配记录 / 合并后针脚 |
| --- | --- | --- | --- |
| PCB1 | 5650 → 5807 | 5651 → 5808 | 175 / 173 |
| PCB1_1 | 5364 → 5521 | 5365 → 5522 | 175 / 173 |
| PCB2 | 2809 → 2963 | 2810 → 2964 | 175 / 173 |
| PCB3 | 3045 → 2849 | 3046 → 2850 | 175 / 173 |

四张板上两条信号依次为 SWCLK、SWDIO。另两针为 GND 与 3V3，U1 上同网焊盘分别有 6 和 5 个。核实方式是按 Designator 找 COMPONENT 的记录 ID，再在 PAD_NET 复合键中核对该 ID 和针号，最后对照 padNet。测试同时检查完整文件的 SHA-256，避免把换行或版本变化当成相同的行号证据。

此项只验证真实工程的索引、网络读取与追溯。这里没有提供 RA6E2 对接的实物线束或固件，不据此推断系统通过。

## 第二轮 · 把真实的 H1 接到虚拟测试转接板

```sh
node scripts/verify-jig.mjs local/viewer/samples/RA6E2-eprj3/RA6E2.eprj3
```

输入来自上面的原始工程，另一端是本项目自制的四个测试点网络夹具。脚本只在内存中改变线束表，先直通，再将测试板侧 CLK 和 DIO 的端子互换，随后把求解出的新表重新读入，最后交换两个锁定的参考针。每张板预期依次得到 PASS、两路 FAIL、修正后 PASS、参考针错误 FAIL 且 BLOCKED。四张板共 16 次核验，末尾的 PASS 表示测试断言成立。加 `--json` 可查看全部计算证据。

这些是软件试验。故障只注入临时线束表，不表示原厂板有问题。转接板仅用于演示网络对应关系，无焊接、带电或实物测试。
