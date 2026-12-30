"""Print a report of the monthly sales."""

import csv
import statistics


def load(path):
    with open(path) as f:
        return [int(row["sales"]) for row in csv.DictReader(f)]


def report(sales):
    total = sum(sales)
    print("Months:", len(sales))
    print("Total:", total)
    print("Mean:", round(statistics.mean(sales), 1))
    print("Best month:", max(sales))


if __name__ == "__main__":
    report(load("sales.csv"))
