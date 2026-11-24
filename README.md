# aria2e.com

本分支（`pages`）为独立的孤立分支（Orphan Branch），用于构建与托管 [aria2e.com](https://aria2e.com) 官方网站。

## 分支作用与内容

本分支包含官网前端完整的静态交付代码与相关设计资产：

* **产品官方首页 (`index.html`)**：Aria2 Explorer 浏览器扩展、DownHub 桌面客户端与 DownCenter 扩展的产品矩阵展示、核心功能特性与官方下载入口。
* **授权购买中心 (`purchase.html`, `js/purchase.js`)**：DownHub 付费版产品目录展示、结账交互、在页条款阅读及授权管理中心入口。
* **法律政策与合规页面 (`terms.html`, `privacy.html`, `refund.html`)**：官方《服务条款》、《隐私政策》及《14天退款政策》。
* **前端基础设施与设计系统 (`css/`, `js/`, `langs/`)**：原生无依赖的响应式样式系统、深浅色主题切换引擎、中英文双语国际化及多环境（Staging / Production）端点配置。

---

## 许可证与版权声明 (License & Copyright)

本仓库与本分支遵循清晰的权利分离与双重许可划分：

1. **Aria2 Explorer 扩展开源核心**：
   托管于主分支（如 `master`）的浏览器扩展核心源码遵循 **BSD 3-Clause License**。

2. **网站设计、专有软件与商业资产（aria2e.com & DownHub）**：
   本分支内包含的网站视觉设计、排版样式、DownHub 桌面客户端专有商标与图标、营销文案、产品目录及各项法律政策，**全部版权所有，由 Alex Hua 保留所有权利**：
   
   > **Copyright © 2023 Alex Hua. All rights reserved.**

   未经著作权人明确书面许可，严禁将上述专有设计与资产用于商业仿冒、未授权镜像（Mirroring）或虚假二次分发。

完整法律声明请参阅根目录下的 [LICENSE](LICENSE) 文件。
