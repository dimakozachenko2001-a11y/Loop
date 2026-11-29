"""Граф залежностей задач: пошук циклів."""
from __future__ import annotations


def find_cycle(edges: dict[int, set[int]]) -> list[int] | None:
    """edges: задача → множина задач, від яких вона залежить.

    Повертає перший знайдений цикл як список id (перший = останній) або None.
    """
    WHITE, GRAY, BLACK = 0, 1, 2
    color: dict[int, int] = {}
    stack: list[int] = []

    nodes = set(edges)
    for deps in edges.values():
        nodes |= deps

    def visit(n: int) -> list[int] | None:
        color[n] = GRAY
        stack.append(n)
        for m in edges.get(n, ()):
            c = color.get(m, WHITE)
            if c == GRAY:
                i = stack.index(m)
                return stack[i:] + [m]
            if c == WHITE:
                r = visit(m)
                if r:
                    return r
        stack.pop()
        color[n] = BLACK
        return None

    for n in sorted(nodes):
        if color.get(n, WHITE) == WHITE:
            r = visit(n)
            if r:
                return r
    return None
