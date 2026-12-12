import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transform } from "esbuild";

const source = readFileSync(new URL("../src/pages/admin-dashboard.tsx", import.meta.url), "utf8");
const component = source.slice(source.indexOf("function DashboardList("), source.indexOf("export default function AdminDashboardPage"));
const { code } = await transform(component, { loader: "tsx", jsx: "transform" });

function renderList(count, open = false) {
  const wrapper = ({ children }) => React.createElement("div", null, children);
  const List = new Function("React", "useState", "Sheet", "Box", "Text", "Icon", `${code}; return DashboardList;`)(
    React, () => [open, () => {}], ({ visible, children }) => visible ? wrapper({ children }) : null,
    wrapper, { Title: wrapper }, () => null,
  );
  return renderToStaticMarkup(React.createElement(List, { title: "Danh sách" },
    Array.from({ length: count }, (_, i) => React.createElement("article", { key: i }, `Dòng ${i + 1}`)),
  ));
}

test("danh sách mặc định chỉ hiện tối đa 5 dòng và nút cuối danh sách", () => {
  for (const count of [0, 3, 5, 6, 55]) {
    const html = renderList(count);
    assert.equal((html.match(/<article/g) || []).length, Math.min(count, 5));
    assert.equal(html.includes("Xem toàn bộ"), count > 5);
    if (count > 5) assert.ok(html.indexOf("Xem toàn bộ") > html.lastIndexOf("</article>"));
  }
});

test("popup mở hiển thị đủ dữ liệu và có nút đóng", () => {
  const html = renderList(12, true);
  assert.equal((html.match(/<article/g) || []).length, 5 + 12);
  assert.ok(html.includes("Dòng 12"));
  assert.ok(html.includes("Đóng danh sách"));
});

test("cả bốn danh sách Dashboard và hai danh sách chi tiết ngày dùng cùng giới hạn", () => {
  assert.equal((source.match(/<DashboardList title=/g) || []).length, 6);
});
