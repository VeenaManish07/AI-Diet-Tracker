(function (global) {
    const DietTracker = (global.DietTracker = global.DietTracker || {});

    function exportGroceryPDF({ currentPlan, categorized, groceryChecked, onlySelected = true }) {
        if (!currentPlan) {
            return { exported: false, reason: "no-plan" };
        }

        let totalIncluded = 0;
        Object.entries(categorized).forEach(([, items]) => {
            const filtered = onlySelected ? items.filter((item) => groceryChecked[item]) : items;
            totalIncluded += filtered.length;
        });

        if (totalIncluded === 0) {
            return { exported: false, reason: "no-items" };
        }

        const { jsPDF } = global.jspdf;
        const doc = new jsPDF();

        // Header Styling
        doc.setFillColor(16, 185, 129); // Emerald-600
        doc.rect(0, 0, 210, 28, "F");

        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(18);
        doc.text("AI Diet Tracker", 14, 18);

        doc.setFontSize(10);
        doc.setFont("helvetica", "normal");
        doc.text("Grocery Checklist", 175, 18, { align: "right" });

        // Metadata Subheader
        doc.setTextColor(100, 116, 139);
        doc.setFontSize(10);
        doc.text(
            `Plan: ${currentPlan.profile.goal} (${currentPlan.profile.dietaryRestrictions || "Standard"})`,
            14,
            38
        );
        doc.text(`Generated: ${new Date().toLocaleDateString()}`, 196, 38, { align: "right" });

        doc.setDrawColor(226, 232, 240);
        doc.line(14, 43, 196, 43);

        let yPos = 52;

        Object.entries(categorized).forEach(([category, items]) => {
            const filteredItems = onlySelected
                ? items.filter((item) => groceryChecked[item])
                : items;

            if (filteredItems.length > 0) {
                if (yPos > 270) {
                    doc.addPage();
                    yPos = 20;
                }

                // Category Title
                doc.setFont("helvetica", "bold");
                doc.setFontSize(12);
                doc.setTextColor(5, 150, 105);
                doc.text(category.toUpperCase(), 14, yPos);
                yPos += 7;

                // Items list
                doc.setFont("helvetica", "normal");
                doc.setFontSize(11);
                doc.setTextColor(30, 41, 59);

                filteredItems.forEach((item) => {
                    if (yPos > 280) {
                        doc.addPage();
                        yPos = 20;
                    }
                    const mark = groceryChecked[item] ? "[X]" : "[  ]";
                    doc.text(`${mark}  ${item}`, 18, yPos);
                    yPos += 7;
                });

                yPos += 5;
            }
        });

        const filename = onlySelected ? "Selected_Grocery_List.pdf" : "Full_Grocery_List.pdf";
        doc.save(filename);

        return { exported: true, filename };
    }

    DietTracker.utils = DietTracker.utils || {};
    DietTracker.utils.pdf = {
        exportGroceryPDF
    };
})(window);
