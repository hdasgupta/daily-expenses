/**
 * @file backend/scripts/sql/masterDataSql.js
 * @description Parameterized SQL query definitions for Master Data Sql.
 * @exports masterDataSql
 */

export const masterDataSql = {
  categories: `
    SELECT c.id,
           c.name,
           COALESCE(c.show_in_inventory, true) AS show_in_inventory,
           CASE
             WHEN EXISTS (SELECT 1 FROM public.categories WHERE COALESCE(is_recipe_category, false) = true)
               THEN COALESCE(c.is_recipe_category, false)
             ELSE COALESCE(c.show_in_inventory, true) AND COALESCE(c.show_in_ingredient_mapping, true)
           END AS is_recipe_category,
           COUNT(i.id)::int AS total_item_count,
           COUNT(i.id) FILTER (WHERE COALESCE(i.show_in_inventory, true) = true)::int AS visible_item_count
      FROM public.categories c
      LEFT JOIN public.items i ON i.category_id = c.id
     GROUP BY c.id, c.name, c.show_in_inventory, c.is_recipe_category
     ORDER BY c.name
  `,
  addCategory:
    "INSERT INTO public.categories(name,show_in_inventory) VALUES($1,$2) RETURNING id,name,COALESCE(show_in_inventory,true) AS show_in_inventory",
  updateCategory:
    "UPDATE public.categories SET name=$1,show_in_inventory=$2,updated_at=now() WHERE id=$3 RETURNING id,name,COALESCE(show_in_inventory,true) AS show_in_inventory",
  deleteCategory: "DELETE FROM public.categories WHERE id=$1",
  itemSearchCondition: "i.name ILIKE $1",
  itemCategoryCondition: (index) => `i.category_id=$${index}`,
  itemCount: (where) => `SELECT COUNT(*) FROM public.items i WHERE ${where}`,
  items: (where, orderBy, limitParam, offsetParam) =>
    `SELECT i.id,
            i.name,
            i.category_id,
            c.name AS category,
            COALESCE(i.show_in_inventory,true) AS show_in_inventory,
            lp.latest_total_cost,
            lp.latest_quantity,
            lp.latest_unit_name,
            CASE
              WHEN COALESCE(lp.latest_quantity, 0) > 0 THEN (lp.latest_total_cost / lp.latest_quantity)::float8
              ELSE NULL
            END AS latest_price_per_unit
       FROM public.items i
       JOIN public.categories c ON c.id=i.category_id
       LEFT JOIN LATERAL (
         SELECT m.approximate_cost::float8 AS latest_total_cost,
                COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0))::float8 AS latest_quantity,
                COALESCE(u.name, pu.name, eu.name) AS latest_unit_name
           FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
           LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e ON e.id = m.expense_id
           LEFT JOIN public.units pu ON pu.id = m.purchased_unit_id
           LEFT JOIN public.units u ON u.id = m.unit_id
           LEFT JOIN public.units eu ON eu.id = e.unit_id
          WHERE m.status = 'purchased'
            AND (
              m.item_id = i.id
              OR (
                m.item_id IS NULL
                AND LOWER(TRIM(m.item_name)) = LOWER(TRIM(i.name))
                AND (m.category_id IS NULL OR m.category_id = i.category_id)
              )
            )
            AND COALESCE(m.approximate_cost, 0) > 0
          ORDER BY (COALESCE(NULLIF(m.quantity, 0), NULLIF(m.purchased_quantity, 0), NULLIF(e.quantity, 0), 0) > 0) DESC,
                   m.purchase_date DESC,
                   m.updated_at DESC,
                   m.id DESC
          LIMIT 1
       ) lp ON true
      WHERE ${where}
      ORDER BY ${orderBy}
      LIMIT ${limitParam} OFFSET ${offsetParam}`,
  addItem:
    "INSERT INTO public.items(category_id,name,show_in_inventory) VALUES($1,$2,$3) RETURNING id,category_id,name,COALESCE(show_in_inventory,true) AS show_in_inventory",
  updateItem:
    "UPDATE public.items SET category_id=$1,name=$2,show_in_inventory=$3,updated_at=now() WHERE id=$4 RETURNING id,category_id,name,COALESCE(show_in_inventory,true) AS show_in_inventory",
  deleteItem: "DELETE FROM public.items WHERE id=$1",
  unitCount: "SELECT COUNT(*) FROM public.units WHERE name ILIKE $1",
  units: (sort, dir) =>
    `SELECT id,name,created_at FROM public.units WHERE name ILIKE $1 ORDER BY ${sort} ${dir} LIMIT $2 OFFSET $3`,
  addUnit: "INSERT INTO public.units(name) VALUES($1) RETURNING id,name",
  updateUnit: "UPDATE public.units SET name=$1,updated_at=now() WHERE id=$2 RETURNING id,name",
  deleteUnit: "DELETE FROM public.units WHERE id=$1",
  metaItems: `
    SELECT i.id,
           i.name,
           COALESCE(i.show_in_inventory,true) AS show_in_inventory,
           COALESCE(m.order_count, 0)::int AS order_count,
           COALESCE(e.expense_count, 0)::int AS expense_count,
           COALESCE(m.last_unit_id, e.last_unit_id) AS unit_id,
           lp.latest_total_cost,
           lp.latest_quantity,
           lp.latest_unit_name,
           CASE
             WHEN COALESCE(lp.latest_quantity, 0) > 0 THEN (lp.latest_total_cost / lp.latest_quantity)::float8
             ELSE NULL
           END AS latest_price_per_unit
      FROM public.items i
      LEFT JOIN (
        SELECT item_id,
               COUNT(*)::int AS order_count,
               (ARRAY_AGG(unit_id ORDER BY updated_at DESC, id DESC) FILTER (WHERE unit_id IS NOT NULL))[1] AS last_unit_id
          FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) marketing_list_items
         WHERE status <> 'removed' AND item_id IS NOT NULL
         GROUP BY item_id
      ) m ON m.item_id = i.id
      LEFT JOIN (
        SELECT item_id,
               COUNT(*)::int AS expense_count,
               (ARRAY_AGG(unit_id ORDER BY expense_date DESC, id DESC) FILTER (WHERE unit_id IS NOT NULL))[1] AS last_unit_id
          FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) expenses
         WHERE item_id IS NOT NULL
         GROUP BY item_id
      ) e ON e.item_id = i.id
      LEFT JOIN LATERAL (
        SELECT ml.approximate_cost::float8 AS latest_total_cost,
               COALESCE(NULLIF(ml.quantity, 0), NULLIF(ml.purchased_quantity, 0), NULLIF(ex.quantity, 0))::float8 AS latest_quantity,
               COALESCE(u.name, pu.name, eu.name) AS latest_unit_name
          FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) ml
          LEFT JOIN (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) ex ON ex.id = ml.expense_id
          LEFT JOIN public.units pu ON pu.id = ml.purchased_unit_id
          LEFT JOIN public.units u ON u.id = ml.unit_id
          LEFT JOIN public.units eu ON eu.id = ex.unit_id
         WHERE ml.status = 'purchased'
           AND (
             ml.item_id = i.id
             OR (
               ml.item_id IS NULL
               AND LOWER(TRIM(ml.item_name)) = LOWER(TRIM(i.name))
               AND (ml.category_id IS NULL OR ml.category_id = i.category_id)
             )
           )
           AND COALESCE(ml.approximate_cost, 0) > 0
         ORDER BY (COALESCE(NULLIF(ml.quantity, 0), NULLIF(ml.purchased_quantity, 0), NULLIF(ex.quantity, 0), 0) > 0) DESC,
                  ml.purchase_date DESC,
                  ml.updated_at DESC,
                  ml.id DESC
         LIMIT 1
      ) lp ON true
     WHERE i.category_id = $1
     ORDER BY COALESCE(m.order_count, 0) DESC, COALESCE(e.expense_count, 0) DESC, LOWER(i.name) ASC, i.id ASC
  `,
  metaUnits: "SELECT id,name FROM public.units ORDER BY name",
};
